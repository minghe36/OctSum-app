// Keep an unresolved request across popup closes; clear it only after the task
// response is durably saved, so a new user operation receives a fresh UUID.
export async function submitTask(
  storage,
  connection,
  params,
  newId = () => crypto.randomUUID()
) {
  const saved = await storage.get('pendingSubmission')
  const signature = JSON.stringify(params)
  const requestId =
    saved.pendingSubmission?.signature === signature
      ? saved.pendingSubmission.requestId
      : newId()
  await storage.set({
    workspace: params.workspace,
    pendingSubmission: { signature, requestId },
  })
  const result = await connection.call('task.submit', { ...params, requestId })
  const task = { ...result, workspace: params.workspace, sourceUrl: params.url }
  await storage.set({ task })
  await storage.remove('pendingSubmission')
  return task
}
