import { lazy, Suspense, useEffect, useId, useRef } from 'react'
import type { ComponentType } from 'react'
import { THEORY_TOPICS } from './theoryData'
import type { TopicKey } from './village'

// 도해는 책을 열 때만 내려받는다. 내려받기에 실패해도 화면 전체가 죽지 않게 도해만 비운다.
const loadFigures = () => import('./TheoryFigures')
const TheoryFigure = lazy<ComponentType<{ topic: TopicKey }>>(() =>
  loadFigures().then(
    (m) => ({ default: m.TheoryFigure }),
    (error) => {
      console.error(error)
      return { default: () => null }
    },
  ),
)

// 불러오는 동안 도해 자리를 비워 둔다. 340은 도해 8개의 평균 높이 + 설명 두 줄 정도.
const figurePlaceholder = (
  <figure className="tb-figure" aria-hidden="true">
    <svg viewBox="0 0 560 340" />
  </figure>
)

export function BookIcon() {
  return (
    <svg width="26" height="20" viewBox="0 0 26 20" aria-hidden="true">
      <path
        d="M13 4C9 1 5 1 1 2v15c4-1 8-1 12 2 4-3 8-3 12-2V2c-4-1-8-1-12 2zm0 0v15"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function BookLink({
  label,
  sub,
  icon = false,
  onClick,
}: {
  label: string
  sub?: string
  icon?: boolean
  onClick: () => void
}) {
  return (
    <button type="button" className="tb-book-link" onClick={onClick}>
      {icon && <BookIcon />}
      <span className="tb-book-link-text">{label}</span>
      {sub && <small className="tb-book-link-sub">{sub}</small>}
    </button>
  )
}

// 네이티브 <dialog> + showModal() 기반 책 오버레이.
// 바깥 클릭·Esc로 닫히며, 열 때 닫기 버튼에 초점을 두고 닫을 때 복귀는 브라우저 기본 동작에 맡긴다.
export function TheoryBook({ topic, onClose }: { topic: TopicKey | null; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const closeBtnRef = useRef<HTMLButtonElement>(null)
  // 책은 닫힌 채로 먼저 마운트되므로, 그때 미리 받아 두면 처음 열 때 글이 밀리지 않는다.
  useEffect(() => {
    loadFigures().catch(() => {})
  }, [])
  const backdropDownRef = useRef(false)
  const titleId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (topic) {
      if (!dialog.open) dialog.showModal()
      if (pageRef.current) pageRef.current.scrollTop = 0
      closeBtnRef.current?.focus({ preventScroll: true })
    } else if (dialog.open) {
      dialog.close()
    }
  }, [topic])

  const data = topic ? THEORY_TOPICS[topic] : null

  return (
    <dialog
      ref={dialogRef}
      className="tb-dialog"
      aria-labelledby={data ? titleId : undefined}
      onClose={onClose}
      onMouseDown={(e) => {
        backdropDownRef.current = e.target === dialogRef.current
      }}
      onClick={(e) => {
        if (backdropDownRef.current && e.target === dialogRef.current) dialogRef.current.close()
        backdropDownRef.current = false
      }}
    >
      {data && (
        <>
          <div className="tb-head">
            <p className="tb-kicker">{data.kicker}</p>
            <button
              ref={closeBtnRef}
              type="button"
              className="tb-close"
              aria-label="이론 책 닫기"
              onClick={() => dialogRef.current?.close()}
            >
              ×
            </button>
          </div>
          <div ref={pageRef} className="tb-page">
            <h2 id={titleId}>{data.title}</h2>
            <p className="tb-en">{data.en}</p>

            <h3>쉽게 말하면</h3>
            <p className="tb-easy">{data.easy}</p>

            <h3>이 게임에서는</h3>
            {data.game.split('\n').map((para) => (
              <p key={para}>{para}</p>
            ))}

            <h3>이론</h3>
            {data.boxes.map(([kind, body]) => (
              <div key={kind} className="tb-box">
                <b className="tb-box-kind">{kind}</b>
                <p>{body}</p>
              </div>
            ))}
            {topic && (
              <Suspense fallback={figurePlaceholder}>
                <TheoryFigure topic={topic} />
              </Suspense>
            )}
            {data.proof && (
              <p className="tb-proof">
                <b>왜 그런가.</b> {data.proof}
              </p>
            )}

            <h3>참고 문헌</h3>
            <ol className="tb-refs">
              {data.refs.map((ref, i) => (
                <li key={i}>
                  {ref.before}
                  {ref.italic && <i>{ref.italic}</i>}
                  {ref.after}
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
    </dialog>
  )
}
