/**
 * 화면 안 확인창. 브라우저 confirm()/alert()는 미리보기·앱 내 웹뷰에서 막히는 경우가 있어 쓰지 않는다.
 */
import { createRoot } from 'react-dom/client'

function open(message: string, withCancel: boolean): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const close = (v: boolean) => {
      root.unmount()
      host.remove()
      resolve(v)
    }
    root.render(
      <div className="modal-back" onClick={() => close(false)}>
        <div className="modal card" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <p>{message}</p>
          <div className="row">
            <span className="spacer" />
            {withCancel && (
              <button className="btn" onClick={() => close(false)}>
                아니오
              </button>
            )}
            <button className="btn primary" autoFocus onClick={() => close(true)}>
              {withCancel ? '예' : '확인'}
            </button>
          </div>
        </div>
      </div>,
    )
  })
}

export const ask = (message: string) => open(message, true)
export const notify = (message: string) => open(message, false).then(() => undefined)
