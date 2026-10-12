export function actionErrorMessage(error: unknown, fallback = 'Could not save your changes. Try again.') {
  if (error instanceof Error && error.message && !('digest' in error) && !/server components render|unexpected response/i.test(error.message)) return error.message
  return fallback
}
