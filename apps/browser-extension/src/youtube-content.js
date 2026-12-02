import { browserApi } from './browser-api.js'
import { mountYoutubeButton } from './youtube-page.js'
import { shadowThemeCss } from './page-button.js'
import { extensionText } from './messages.js'
import css from './extension.css?inline'
import logo from '../../../crates/icons/128x128.png?inline'

const { window, document } = globalThis
if (window.top === window && !window.__octsumYoutubeButton) {
  window.__octsumYoutubeButton = mountYoutubeButton({
    api: browserApi,
    document,
    window,
    css: shadowThemeCss(css),
    logo,
    t: key => extensionText(browserApi.i18n.getUILanguage(), key),
  })
}
