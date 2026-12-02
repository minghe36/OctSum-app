import i18n from '@app/i18n'
import './extension.css'
i18n.changeLanguage(navigator.language.startsWith('zh') ? 'zh' : 'en')
document.documentElement.classList.toggle(
  'dark',
  matchMedia('(prefers-color-scheme: dark)').matches
)
export { i18n }
