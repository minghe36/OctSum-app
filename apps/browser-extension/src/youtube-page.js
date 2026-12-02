import { mountPageButton } from './page-button.js'
import { youtubePage } from './page-task.js'

export function mountYoutubeButton(options) {
  return mountPageButton({
    ...options,
    adapter: {
      parse: youtubePage,
      tag: 'octsum-youtube-action',
      guard: '__octsumYoutubeButton',
      before: true,
      height: 40,
      logoSize: 28,
      findAnchor(document) {
        for (const group of document.querySelectorAll(
          'ytd-watch-metadata #top-level-buttons-computed'
        )) {
          if (group.closest('[hidden]')) continue
          const like = group.querySelector(
            'segmented-like-dislike-button-view-model, ytd-segmented-like-dislike-button-renderer, yt-segmented-like-dislike-button-view-model'
          )
          if (!like) continue
          let element = like
          while (element.parentElement !== group)
            element = element.parentElement
          return {
            element,
            colorElement: like.querySelector('button') || group,
          }
        }
        return null
      },
    },
  })
}
