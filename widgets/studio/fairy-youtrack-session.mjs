export function youTrackSessionError(status, code) {
  return status === 401 && code === "youtrack_session_required" || status === 403 && code === "youtrack_account_changed";
}

export function matchesYouTrackSubject(session, expectedSubject, workspaceId) {
  return Boolean(session?.subject && (!expectedSubject || session.subject === expectedSubject ||
    workspaceId && session.previousSubject === expectedSubject));
}
