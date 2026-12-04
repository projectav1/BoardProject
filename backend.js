const entities = require("@jetbrains/youtrack-scripting-api/entities");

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
  ctx.response.json({issue:{id:issue.idReadable,url:issue.url}});
}

exports.httpHandler = {
  endpoints: [
    {scope:"project", method:"GET", path:"document", permissions:["READ_ISSUE"], handle:read},
    {scope:"project", method:"POST", path:"document", permissions:["UPDATE_ISSUE"], handle:save},
    {scope:"project", method:"POST", path:"issue", permissions:["READ_ISSUE"], handle:issueLink}
  ]
};
