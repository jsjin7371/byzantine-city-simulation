// 결과 탐색과 비교 화면의 이전·슬라이더·다음 턴 조작부. 클래스와 문구는 화면마다 받는다.
export function TurnNav({
  turns,
  index,
  onTurn,
  className,
  id,
  label,
  inputLabel,
  valueText,
  prevText,
  nextText,
  prevLabel,
  nextLabel,
}: {
  turns: number[]
  index: number
  onTurn: (turn: number) => void
  className: string
  id: string
  label: string
  inputLabel: string
  valueText: string
  prevText: string
  nextText: string
  prevLabel?: string
  nextLabel?: string
}) {
  return (
    <div className={className}>
      <button disabled={index <= 0} onClick={() => onTurn(turns[index - 1])} aria-label={prevLabel}>
        {prevText}
      </button>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="range"
        min={0}
        max={Math.max(0, turns.length - 1)}
        value={Math.max(0, index)}
        disabled={!turns.length}
        aria-label={inputLabel}
        aria-valuetext={valueText}
        onChange={(e) => onTurn(turns[Number(e.target.value)])}
      />
      <button
        disabled={index < 0 || index >= turns.length - 1}
        onClick={() => onTurn(turns[index + 1])}
        aria-label={nextLabel}
      >
        {nextText}
      </button>
    </div>
  )
}
