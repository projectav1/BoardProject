const entities = require("@jetbrains/youtrack-scripting-api/entities");
const http = require("@jetbrains/youtrack-scripting-api/http");

const MAX_DOCUMENT = 160000;
const mutationId = /^[a-zA-Z0-9_-]{1,80}$/;

function snapshot(project) {
  const stored = project.extensionProperties.atolyeDocument;
  if (stored) {
    try {
      return JSON.parse(stored);
    } catch (error) {
      throw new Error("Atölye belgesi okunamadı");
    }
  }
  return {revision:0, document:null, mutations:[]};
}

function reply(ctx, state, accepted) {
  ctx.response.json({revision:state.revision, document:state.document, accepted:accepted});
}

function read(ctx) {
  reply(ctx,snapshot(ctx.project),false);
}

function save(ctx) {
  const input = ctx.request.json();
  if (!input || typeof input.mutation !== "string" || !mutationId.test(input.mutation) ||
      !Number.isSafeInteger(input.revision) || input.revision < 0 ||
      !input.document || !Array.isArray(input.document.layers) || input.document.layers.length > 500 ||
      !Array.isArray(input.document.comments) || input.document.comments.length > 250 ||
      typeof input.document.name !== "string") {
    ctx.response.json({error:"invalid_document"});
    return;
  }
  const state = snapshot(ctx.project);
  if (state.mutations.indexOf(input.mutation) >= 0) {
    reply(ctx,state,true);
    return;
  }
  if (input.revision !== state.revision) {
    reply(ctx,state,false);
    return;
  }
  const next = {
    revision:state.revision+1,
    document:input.document,
    mutations:state.mutations.slice(-31).concat(input.mutation)
  };
  const encoded = JSON.stringify(next);
  if (encoded.length > MAX_DOCUMENT) {
    ctx.response.json({error:"document_limit"});
    return;
  }
  ctx.project.extensionProperties.atolyeDocument = encoded;
  reply(ctx,next,true);
}

function issueLink(ctx) {
  const input = ctx.request.json();
  if (!input || typeof input.id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(input.id)) {
    ctx.response.json({issue:null});
    return;
  }
  const issue = entities.Issue.findById(input.id);
  if (!issue || issue.project.key !== ctx.project.key || !issue.isVisibleTo(ctx.currentUser)) {
    ctx.response.json({issue:null});
    return;
  }
  ctx.response.json({issue:{id:issue.id,url:issue.url}});
}

function serviceOrigin(value) {
  if (typeof value !== "string") return null;
  const match = /^https:\/\/(\[[0-9a-f:.]+\]|[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::(\d+))?\/?$/.exec(value.trim().toLowerCase());
  if (!match) return null;
  const port = match[2] === undefined ? 443 : Number(match[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  let host = match[1];
  if (host[0] === "[") {
    let address = host.slice(1, -1);
    if (address.includes(".")) {
      const last = address.lastIndexOf(":");
      const octets = address.slice(last + 1).split(".");
      if (octets.length !== 4 || octets.some((part) => !/^(?:0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255)) return null;
      address = address.slice(0, last + 1) + ((Number(octets[0]) << 8) | Number(octets[1])).toString(16) + ":" +
        ((Number(octets[2]) << 8) | Number(octets[3])).toString(16);
    }
    const halves = address.split("::");
    if (halves.length > 2) return null;
    const left = halves[0] ? halves[0].split(":") : [];
    const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
    const count = left.length + right.length;
    if ((halves.length === 1 ? count !== 8 : count >= 8) ||
        left.concat(right).some((part) => !/^[0-9a-f]{1,4}$/.test(part))) return null;
    const words = left.map((part) => parseInt(part, 16)).concat(Array(8 - count).fill(0), right.map((part) => parseInt(part, 16)));
    let start = -1, length = 1;
    for (let i = 0; i < words.length;) {
      if (words[i] !== 0) { i++; continue; }
      let end = i + 1;
      while (end < words.length && words[end] === 0) end++;
      if (end - i > length) { start = i; length = end - i; }
      i = end;
    }
    const parts = words.map((word) => word.toString(16));
    host = "[" + (start < 0 ? parts.join(":") : parts.slice(0, start).join(":") + "::" + parts.slice(start + length).join(":")) + "]";
  }
  return "https://" + host + (port === 443 ? "" : ":" + port);
}

function fairySession(ctx) {
  const user = ctx.currentUser;
  if (!user || !user.login || user.login.toLowerCase() === "guest" || user.isBanned || user.isSystem) {
    ctx.response.json({error:"fairy_forbidden"});
    return;
  }
  const configured = ctx.settings && ctx.settings.fairyServiceOrigin;
  const origin = serviceOrigin(configured);
  const secret = ctx.settings && ctx.settings.fairyBridgeSecret;
  if (!origin || !secret) {
    ctx.response.json({error:"fairy_not_configured"});
    return;
  }
  try {
    const connection = new http.Connection(origin, null, 5000);
    connection.bearerAuth(secret);
    connection.addHeader("Content-Type", "application/json");
    const result = connection.postSync("/api/youtrack/launch", [], JSON.stringify({
      projectId: ctx.project.key,
      id: user.ringId || user.login,
      name: user.fullName || user.login,
      avatarUrl: user.avatarUrl || undefined,
      role: user.hasPermission("UPDATE_ISSUE", ctx.project) ? "editor" : "viewer"
    }));
    if (result && result.code === 201) {
      const data = result.json();
      if (data && typeof data.url === "string" && data.url.startsWith(origin) &&
          /^\/fairy\/connect#[A-Za-z0-9_-]{43}$/.test(data.url.slice(origin.length))) {
        ctx.response.json({url:data.url, expiresInMs:Number.isFinite(data.expiresInMs) && data.expiresInMs > 0 ? data.expiresInMs : 60000});
        return;
      }
    }
    ctx.response.json({error:result && result.code === 404 ? "fairy_not_mapped" : "fairy_unavailable"});
  } catch {
    ctx.response.json({error:"fairy_unavailable"});
  }
}

exports.httpHandler = {
  endpoints: [
    {scope:"project", method:"GET", path:"document", permissions:["READ_ISSUE"], handle:read},
    {scope:"project", method:"POST", path:"document", permissions:["UPDATE_ISSUE"], handle:save},
    {scope:"project", method:"POST", path:"issue", permissions:["READ_ISSUE"], handle:issueLink},
    {scope:"project", method:"POST", path:"fairySession", permissions:["READ_ISSUE"], handle:fairySession}
  ]
};
