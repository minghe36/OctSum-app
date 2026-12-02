import { browserApi } from './browser-api.js'
import { mountBilibiliButton, shadowThemeCss } from './bilibili-page.js'
import { extensionText } from './messages.js'
import css from './extension.css?inline'
import logo from '../../../crates/icons/128x128.png?inline'

const { window, document } = globalThis

if (window.top === window && !window.__octsumBilibiliButton) {
  const isolatedCss = shadowThemeCss(css)
  // Theme tokens and utility styles stay in the shadow tree, never in the site.
  window.__octsumBilibiliButton = mountBilibiliButton({
    api: browserApi,
    document,
    window,
    css: isolatedCss,
    logo,
    t: key => extensionText(browserApi.i18n.getUILanguage(), key),
  })
}
