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

function fairySession(ctx) {
  const user = ctx.currentUser;
  if (!user || !user.login || user.login.toLowerCase() === "guest" || user.isBanned || user.isSystem) {
    ctx.response.json({error:"fairy_forbidden"});
    return;
  }
  const configured = ctx.settings && ctx.settings.fairyServiceOrigin;
  const origin = typeof configured === "string" && configured.trim().toLowerCase().replace(/\/$/, "").replace(/:443$/, "");
  const secret = ctx.settings && ctx.settings.fairyBridgeSecret;
  if (!origin || !/^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[1-9]\d{0,4})?$/.test(origin) || !secret) {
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
