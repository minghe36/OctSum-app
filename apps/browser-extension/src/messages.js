import en from '../../../packages/i18n/locales/en.json' with { type: 'json' }
import zh from '../../../packages/i18n/locales/zh.json' with { type: 'json' }
export function extensionText(language, key) {
  const values = language?.startsWith('zh') ? zh : en
  return (
    values['extension.' + key] ||
    values.extension?.[key] ||
    en['extension.' + key] ||
    en.extension?.[key] ||
    key
  )
}
