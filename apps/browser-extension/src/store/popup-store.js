import { createBrowserExtensionStore } from '../../../../packages/shared/src/stores/browser-extension/index.js'
import { connectBackground as connectNative } from '../page-task'
import { submitTask } from '../submission'
import { logger } from '../../../desktop/src/lib/logger'
import { browserApi } from '../browser-api'
import { connectYoutubeCookies } from '../cookies'
export { isExtensionTaskActive } from '../../../../packages/shared/src/stores/browser-extension/index.js'
export const popupStore = createBrowserExtensionStore({
  api: browserApi,
  connectNative,
  submitTask,
  logger,
  connectYoutubeCookies,
  collectConnectionTrace: true,
})
