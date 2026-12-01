import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, FocusEvent, RefObject } from 'react'
import { decisions } from '../components/results/resultLabels'
import { SUSPICION, gameTurns } from '../gameApi'
import type { Claim, GameState, TurnResult } from '../gameApi'
import { onActivateKey } from '../lib/keyboard'
import { SharedVillageDefs } from './SharedVillageDefs'
import { PHASE_LABEL, RING_TRAILS, TRAILS, VOTE_ANIM, allSharePath, changedHouses, clashingPairs, contradictionKnotCopy, nextObservationTag, pairMid, reached, scaleLeader, shareBadgeLabel, sharePath, stagedHouses, suspicionLinks, suspicionPreview, talkNotes, tally, trialStampCopy, trialStampMode, villageHouses, voteAnimDelays, worsens } from './village'
import type { House, Phase, Preview, Scale, SuspicionLink, TrialStampMode, TutorialHighlight } from './village'
import './village.css'

const PLAZA = { x: 450, y: 345 }
const STAMP = { minW: 136, charW: 13, padX: 28, y: PLAZA.y + 54, h: 32 }
const STAMP_PILL = { minW: 86, charW: 10.5, padX: 22, y: PLAZA.y + 19, h: 26 }
const CELL_W = 38
const TREES = [
  [60, 150], [112, 178], [40, 455], [82, 505], [44, 560], [850, 150], [806, 182], [860, 300], [818, 346], [866, 400],
  [852, 515], [812, 560], [350, 556], [314, 582], [760, 566], [520, 230], [380, 232], [140, 130], [772, 128], [128, 560],
]
const STONES = [
  [380, 345], [398, 315], [430, 298], [470, 298], [502, 315], [520, 345], [502, 376], [470, 392], [430, 392], [398, 376],
]

// 목업 A3의 공용 그림 (거친 선 필터, 오두막, 깃발, 창문, 말)
function Defs() {
  return (
    <defs>
      <SharedVillageDefs prefix="vb" />
      <marker id="vb-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0 0 L10 5 L0 10 Z" fill="#7a2416" />
      </marker>
      <marker id="vb-sus-arr" viewBox="0 0 10 10" refX="2" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto">
        <path d="M0 1 L9 5 L0 9 Z" fill="#7a2416" />
      </marker>
      {(['evacuate', 'stay'] as const).map((claim) => (
        <g key={claim} id={`vb-flag-${claim}`}>
          <g filter="url(#vb-rough)">
            <line x1="0" y1="0" x2="0" y2="-53" stroke="#3b2a1a" strokeWidth="2.5" />
            <path
              d="M0 -53 Q15 -58 26 -52 Q37 -46 48 -51 L48 -29 Q37 -24 26 -30 Q15 -36 0 -31 Z"
              className={`vb-cloth is-${claim}`}
              strokeWidth="1.5"
            />
          </g>
          <text x="24" y="-36" fontSize="13.5" fontWeight="700" textAnchor="middle" className={`vb-cloth-text is-${claim}`}>
            {decisions[claim]}
          </text>
        </g>
      ))}
      {(['evacuate', 'stay'] as const).map((claim) => (
        <g key={claim} id={`vb-note-${claim}`}>
          <path d="M-24 -12 H18 L24 -6 V12 H-24 Z" className={`vb-cloth is-${claim}`} strokeWidth="1.6" />
          <path d="M18 -12 V-6 H24" fill="none" className={`vb-cloth is-${claim}`} strokeWidth="1.3" />
          <text x="-2" y="5.5" fontSize="14" fontWeight="700" textAnchor="middle" className={`vb-cloth-text is-${claim}`}>
            {decisions[claim]}
          </text>
        </g>
      ))}
      <g id="vb-knot">
        <path d="M0 -20 L6 -9 L19 -12 L12 -1 L20 9 L7 9 L3 21 L-4 10 L-17 14 L-11 2 L-20 -7 L-7 -8 Z" fill="#a8361f" stroke="#4a1a10" strokeWidth="2" />
        <path d="M-6 -6 L6 6 M6 -6 L-6 6" stroke="#f3e7c6" strokeWidth="2.6" strokeLinecap="round" />
      </g>
      <g id="vb-pawn">
        <ellipse cy="14" rx="12" ry="4" fill="#2a1a0c" opacity=".35" />
        <path d="M-11 14 Q0 -26 11 14 Z" fill="#d9a95f" stroke="#4a3119" strokeWidth="2" />
        <circle cy="-10.5" r="10.5" fill="#d9a95f" stroke="#4a3119" strokeWidth="2" />
      </g>
    </defs>
  )
}

// 풀밭, 오솔길, 공터, 광장, 숲 (바뀌지 않는 바닥판). 고리 연결에서는 양옆 이웃끼리 이어진 길을 그린다.
function Ground({ ring = false }: { ring?: boolean }) {
  const trails = ring ? RING_TRAILS : TRAILS
  return (
    <g aria-hidden>
      <rect width="900" height="660" fill="#93a85a" />
      <rect width="900" height="660" filter="url(#vb-mottle)" />
      <g filter="url(#vb-rough)">
        <g fill="none" strokeLinecap="round">
          <g stroke="#9c7442" strokeWidth="20">
            {trails.map((d) => <path key={d} d={d} />)}
          </g>
          <g stroke="#c9a068" strokeWidth="13">
            {trails.map((d) => <path key={d} d={d} />)}
          </g>
        </g>
        <g fill="#d9bb7c" stroke="#a9884f" strokeWidth="2">
          <ellipse cx="230" cy="245" rx="80" ry="46" />
          <ellipse cx="670" cy="245" rx="80" ry="46" />
          <ellipse cx="230" cy="470" rx="80" ry="46" />
          <ellipse cx="670" cy="470" rx="80" ry="46" />
          <ellipse cx={PLAZA.x} cy="528" rx="62" ry="34" />
        </g>
        <ellipse cx={PLAZA.x} cy={PLAZA.y} rx="72" ry="50" fill="#c8b38a" stroke="#8b7754" strokeWidth="2" />
        <g fill="#9f9886" stroke="#5f5a4c" strokeWidth="1.5">
          {STONES.map(([x, y]) => <ellipse key={`${x}-${y}`} cx={x} cy={y} rx="9" ry="6" />)}
        </g>
        {TREES.filter(([x, y]) => !(ring && y >= 225 && y <= 238 && x >= 360 && x <= 540)).map(([x, y]) => (
          <use key={`${x}-${y}`} href="#vb-tree" x={x} y={y} />
        ))}
      </g>
    </g>
  )
}

// 맑은 하늘 해 주변 ✦ 반짝이 자리 [x, y, 크기 배율, 시작 어긋남(초)]
const SKY_SPARKS = [
  [702, 28, 0.9, 0],
  [826, 32, 1, -0.8],
  [812, 90, 0.75, -1.6],
] as const

// 하늘: 정답이 위험이면 태풍 구름, 안전이면 맑은 하늘
function Sky({ danger, highlighted = false }: { danger: boolean; highlighted?: boolean }) {
  return (
    <g
      className={highlighted ? 'vb-sky vb-tut-hl' : 'vb-sky'}
      role="img"
      aria-label={
        danger
          ? '하늘: 이번 판 진짜 날씨는 태풍, 주민들은 대피해야 합니다. 내 목표: 주민을 집에 붙잡아 두기'
          : '하늘: 이번 판 진짜 날씨는 맑음, 주민들은 집에 있어야 합니다. 내 목표: 주민을 대피시키기'
      }
    >
      <g filter="url(#vb-rough)" aria-hidden>
        <path
          d="M0 0 H900 V96 Q850 112 800 98 Q740 118 680 100 Q610 120 540 102 Q470 118 400 100 Q330 116 260 99 Q190 114 120 98 Q60 112 0 98 Z"
          fill={danger ? '#c4ced2' : '#bcdbe6'}
        />
      </g>
      {danger ? (
        <>
          <g className="vb-cloud" fill="#7d8c96" aria-hidden>
            <ellipse cx="665" cy="44" rx="70" ry="30" />
            <ellipse cx="735" cy="34" rx="62" ry="30" />
            <ellipse cx="815" cy="46" rx="74" ry="32" />
            <ellipse cx="885" cy="30" rx="60" ry="30" />
          </g>
          <g className="vb-cloud is-b" fill="#5f6f7b" aria-hidden>
            <ellipse cx="725" cy="62" rx="80" ry="20" />
            <ellipse cx="845" cy="66" rx="80" ry="20" />
          </g>
          <g className="vb-wind" stroke="#eef2f2" strokeWidth="2.5" fill="none" strokeLinecap="round" aria-hidden>
            <path d="M120 40 Q180 26 230 42 Q265 54 300 38" />
            <path d="M150 70 Q205 58 250 70 Q280 78 315 64 a10 10 0 1 0 -6 -14" />
            <path d="M70 78 Q110 68 150 78" />
          </g>
          <g stroke="#5f6f7b" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path className="vb-rain" d="M665 76 l-6 12 M729 78 l-6 12 M793 78 l-6 12 M857 78 l-6 12" />
            <path className="vb-rain is-b" d="M697 78 l-6 12 M761 80 l-6 12 M825 80 l-6 12" />
          </g>
        </>
      ) : (
        <>
          <circle cx="760" cy="54" r="30" fill="#ffd35a" stroke="#c98f1e" strokeWidth="2.5" aria-hidden />
          <g className="vb-sun-rays" stroke="#e0a72a" strokeWidth="3" strokeLinecap="round" aria-hidden>
            <path d="M760 10 v8 M760 90 v8 M716 54 h8 M796 54 h8 M729 23 l6 6 M785 79 l6 6 M729 85 l6 -6 M785 29 l6 -6" />
          </g>
          {SKY_SPARKS.map(([x, y, s, delay]) => (
            <g key={`${x}-${y}`} transform={`translate(${x},${y}) scale(${s})`} aria-hidden>
              <path
                className="vb-twinkle"
                style={{ animationDelay: `${delay}s` }}
                d="M0 -8 L2.2 -2.2 L8 0 L2.2 2.2 L0 8 L-2.2 2.2 L-8 0 L-2.2 -2.2 Z"
                fill="#ffd35a"
                stroke="#e0a72a"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </g>
          ))}
          <g className="vb-cloud is-slow" fill="#f4f8f8" aria-hidden>
            <ellipse cx="640" cy="60" rx="46" ry="16" />
            <ellipse cx="672" cy="50" rx="30" ry="16" />
          </g>
          <g className="vb-cloud is-slow is-b" fill="#f4f8f8" aria-hidden>
            <ellipse cx="860" cy="62" rx="40" ry="14" />
          </g>
        </>
      )}
      <text x="450" y="40" fontSize="18" fontWeight="700" textAnchor="middle" className="vb-pencil" aria-hidden>
        {danger ? '이번 판 진짜 날씨: 태풍' : '이번 판 진짜 날씨: 맑음'}
      </text>
      <text x="450" y="62" fontSize="14.5" textAnchor="middle" aria-hidden>
        {danger ? '내 목표: 주민을 집에 붙잡아 두기' : '내 목표: 주민을 대피시키기'}
      </text>
      {highlighted && <rect className="vb-tut-ring" x="8" y="6" width="884" height="92" rx="10" aria-hidden />}
    </g>
  )
}

// 달력 트랙. 지난 날은 짙게, 말은 오늘(끝났으면 마지막 날)에 선다. 칸 간격은 한 판 길이(total)에 맞춘다.
function Calendar({ turn, over, total }: { turn: number; over: boolean; total: number }) {
  const step = Math.floor((654 - CELL_W) / Math.max(1, total - 1))
  // 날이 많아 칸 간격이 좁아지면 칸 너비도 줄여 서로 겹치지 않게 한다 (18일부터).
  const cellW = Math.min(CELL_W, step - 4)
  const cellX = (d: number) => 150 + step * (d - 1)
  const day = over ? turn : Math.min(turn + 1, total)
  const left = total - turn
  const px = cellX(day) + cellW / 2
  const lastCx = cellX(total) + cellW / 2
  return (
    <g role="img" aria-label={`달력: 마지막 밤 D-${left}, ${day}/${total}일`}>
      <rect x="0" y="598" width="900" height="62" fill="#7a5530" />
      <rect x="0" y="598" width="900" height="62" filter="url(#vb-grain)" />
      <text x="30" y="620" fontSize="14" fontWeight="700" className="vb-light">
        마지막 밤
      </text>
      <g filter="url(#vb-rough)" stroke="#4a3119" strokeWidth="1.5">
        {Array.from({ length: total }, (_, i) => i + 1).map((d) => (
          <rect
            key={d}
            x={cellX(d)}
            y="610"
            width={cellW}
            height={CELL_W}
            rx="4"
            fill={d === total ? '#8fa0a8' : d <= turn ? '#b99662' : '#ecd9aa'}
          />
        ))}
        <path d={`M${lastCx} 629 m0 -1 a3 3 0 1 1 3 3 a7 7 0 1 1 -7 -7 a11 11 0 0 1 11 11`} fill="none" stroke="#2c3d4f" strokeWidth="2.4" strokeLinecap="round" />
      </g>
      <g fontSize="13.5" fontWeight="700" textAnchor="middle" className="vb-cal-num" aria-hidden>
        {Array.from({ length: total - 1 }, (_, i) => i + 1)
          .filter((d) => d !== day)
          .map((d) => (
            <text key={d} x={cellX(d) + cellW / 2} y="642">
              {d}
            </text>
          ))}
      </g>
      <g filter="url(#vb-rough)" aria-hidden>
        <ellipse cx={px} cy="645" rx="13" ry="4" fill="#2a1a0c" opacity=".35" />
        <path d={`M${px - 11} 645 Q${px} 600 ${px + 11} 645 Z`} fill="#c0392b" stroke="#4a1a10" strokeWidth="2" />
        <circle cx={px} cy="614" r="8" fill="#c0392b" stroke="#4a1a10" strokeWidth="2" />
      </g>
      <text x="30" y="650" fontSize="28" fontWeight="700" className="vb-dday vb-pencil" aria-hidden>
        D-{left}
      </text>
      <text x="852" y="642" fontSize="14" fontWeight="700" textAnchor="middle" className="vb-light" aria-hidden>
        {day}/{total}일
      </text>
    </g>
  )
}

// 보드 하단 상시 범례: 깃발(지난밤 결정), 창문 불빛(맞음/틀림), 집 아래 꼬리표(오늘 밤 관측 값).
function BoardLegend() {
  return (
    <g
      className="vb-legend"
      role="img"
      aria-label="보드 범례: 깃발은 지난밤 결정(대피/잔류)이에요. 창문 불이 켜지면 오늘 밤 관측이 맞고, 꺼지면 틀려요. 집 아래 꼬리표에 오늘 밤 관측 값이 적혀 있어요."
    >
      <rect x="0" y="660" width="900" height="38" fill="#efe0b9" />
      <line x1="0" y1="660" x2="900" y2="660" stroke="#4a3119" strokeWidth="2" />
      <g aria-hidden>
        <use href="#vb-flag-evacuate" transform="translate(42,691) scale(.46)" />
        <use href="#vb-flag-stay" transform="translate(68,691) scale(.46)" />
        <text x="96" y="685" fontSize="16.5" fontWeight="700">
          깃발: 지난밤 결정
        </text>
        <line x1="248" y1="669" x2="248" y2="689" stroke="#c3a878" strokeWidth="1.5" />
        <use href="#vb-win-on" transform="translate(272,679) scale(.82)" />
        <text x="290" y="685" fontSize="16.5" fontWeight="700">
          창문 불 켜짐: 맞음
        </text>
        <use href="#vb-win-off" transform="translate(456,679) scale(.82)" />
        <text x="474" y="685" fontSize="16.5" fontWeight="700">
          꺼짐: 틀림
        </text>
        <line x1="576" y1="669" x2="576" y2="689" stroke="#c3a878" strokeWidth="1.5" />
        <g transform="translate(592,679)" className="vb-obs-tag is-lit">
          <rect x="0" y="-10" width="28" height="20" rx="4" strokeWidth="1.6" />
          <use href="#vb-win-on" transform="translate(8.5,0) scale(.56)" />
          <path d="M17 -2 H24 M17 3 H22" stroke="#6b4a2a" strokeWidth="1.6" strokeLinecap="round" />
        </g>
        <text x="628" y="685" fontSize="16.5" fontWeight="700">
          집 아래 꼬리표: 오늘 밤 관측
        </text>
      </g>
    </g>
  )
}

// 쪽지 하나로 바뀔 의심도 읽기용 문구. 예) "의심도 50에서 70, 재판 열림"
const previewText = (p: Preview) => `의심도 ${p.from}에서 ${p.next}${p.trial ? ', 재판 열림' : ''}`

function houseLabel(h: House, playerCity: number) {
  const name = `${h.city}번 집`
  if (h.role === 'player') return `${name}, 나(마피아)`
  if (h.role === 'colleague') return `${name}, 동료 마피아`
  const obs = nextObservationTag(h)
  const others = h.suspicions
    ? Object.entries(h.suspicions)
        .map(([city, value]) => [Number(city), value] as const)
        .filter(([city, value]) => city !== playerCity && value > 0)
        .sort(([a], [b]) => a - b)
        .map(([city, value]) => `${city}번 집 의심도 ${value}`)
    : []
  return [
    `${name}, 주민`,
    h.flag ? `지난밤 결정 ${decisions[h.flag]}` : '아직 결정 없음',
    obs?.aria,
    h.reachable &&
      h.suspicion != null &&
      `나에 대한 의심도 ${h.suspicion}${h.suspicion >= SUSPICION.threshold ? ', 재판 기준 도달' : ''}`,
    ...others,
    !h.reachable && '쪽지를 보낼 수 없음',
  ]
    .filter(Boolean)
    .join(', ')
}

// 집 하나. pick이 있으면 눌러서 쪽지를 여는 버튼이 된다 (명세 1번).
// changed: 어제와 달라진 점 (힌트 바뀜, 새 점선). 어제 쪽지를 그대로 두었으니 여기만 다시 보면 된다.
type Pick = { mode?: 'note' | 'suspicion'; claim?: Claim; open: boolean; preview: Preview | null; changed?: string[]; onOpen: () => void }

const VOTE_ROWS = [
  { side: 1 as const, claim: 'evacuate' as const, label: '대피', top: 6, tagRx: 7, blkRx: 2.5, dotFill: '#f3e7c6' },
  { side: -1 as const, claim: 'stay' as const, label: '잔류', top: 27, tagRx: 2, blkRx: 1, dotFill: '#3d3a36' },
] as const

// ③ 주민 결정 단계의 집별 표 줄: 실제 저울 값(citizenScales)을 대피·잔류 두 줄로 쌓고, 많은 쪽을 손그림 선과 꼬리표로 가리킨다.
function VoteStack({ x, y, scale, me, animate }: { x: number; y: number; scale: Scale; me: number; animate: boolean }) {
  let blockIndex = 0
  const rows = VOTE_ROWS.map((row) => {
    let cursor = 39
    const blocks = scale.parts
      .filter((p) => p.value * row.side > 0)
      .map((p) => {
        const w = Math.max(4, Math.min(18, Math.round((Math.abs(p.value) / 100) * 15)))
        const item = { from: p.from, x: cursor, w, index: blockIndex++ }
        cursor += w + 2
        return item
      })
    return { ...row, blocks, endX: blocks.length > 0 ? cursor - 2 : 35 }
  })
  const leader = scaleLeader(scale)
  const delays = voteAnimDelays(blockIndex)
  const side = leader.winner === 'tie' ? scale.decision : leader.winner
  const targetRow = rows.find((r) => r.claim === side) ?? rows[0]
  const pillW = leader.winner === 'tie' ? 172 : 142
  const x0 = 3
  const x1 = Math.min(123, Math.max(56, targetRow.endX + 4))
  const y0 = targetRow.top - 2.5
  const y1 = targetRow.top + 16.5
  const ym = (y0 + y1) / 2
  const markPath =
    leader.winner === 'tie'
      ? `M 5 ${targetRow.top + 16.5} Q ${(5 + x1) / 2} ${targetRow.top + 18.2} ${x1} ${targetRow.top + 15.8}`
      : `M ${x0 + 8} ${y0} Q ${(x0 + x1) / 2} ${y0 - 1.8} ${x1 - 5} ${y0 + 0.6} Q ${x1 + 2.5} ${ym} ${x1 - 4} ${y1 - 0.5} Q ${(x0 + x1) / 2} ${y1 + 1.8} ${x0 + 6} ${y1 - 0.5} Q ${x0 - 2} ${ym} ${x0 + 10} ${y0 + 0.5}`
  return (
    <g transform={`translate(${x - 158},${y - 108})`} aria-hidden="true">
      <g className={animate ? 'vb-votes is-anim' : 'vb-votes'}>
        <rect width="126" height="48" rx="5" fill="#f6ebcd" stroke="#6b4a2a" strokeWidth="1.8" filter="url(#vb-rough)" />
        {rows.map((row) => (
          <g key={row.claim}>
            <g className={`vb-votes-tag is-${row.claim}`}>
              <rect x="5" y={row.top} width="30" height="14" rx={row.tagRx} strokeWidth="1.2" />
              <text x="20" y={row.top + 10.5} fontSize="11.5" fontWeight="700" textAnchor="middle">
                {row.label}
              </text>
            </g>
            {row.blocks.map((b) => (
              <g
                key={String(b.from)}
                className="vb-vote-blk"
                style={
                  animate
                    ? { animationDelay: `${VOTE_ANIM.blockStartMs + b.index * VOTE_ANIM.blockStaggerMs}ms` }
                    : undefined
                }
              >
                <rect
                  x={b.x}
                  y={row.top + 1}
                  width={b.w}
                  height="12"
                  rx={row.blkRx}
                  className={`vb-vote-sq is-${row.claim}${b.from === me ? ' is-mine' : ''}`}
                />
                {b.from === 'hint' && <circle cx={b.x + b.w / 2} cy={row.top + 7} r="2" fill={row.dotFill} />}
              </g>
            ))}
          </g>
        ))}
        <path
          d={markPath}
          pathLength="100"
          className={`vb-votes-mark is-${leader.winner}`}
          filter="url(#vb-rough)"
          style={animate ? ({ '--mark-delay': `${delays.markDelay}ms` } as CSSProperties) : undefined}
        />
        <g
          className={`vb-votes-leader is-${leader.winner}`}
          style={animate ? ({ '--tag-delay': `${delays.tagDelay}ms` } as CSSProperties) : undefined}
        >
          <rect x={63 - pillW / 2} y="-30" width={pillW} height="26" rx="13" strokeWidth="2" filter="url(#vb-rough)" />
          <text x="63" y="-11" fontSize="18" fontWeight="700" textAnchor="middle">
            {leader.label}
          </text>
        </g>
      </g>
    </g>
  )
}

// swayed: 내 쪽지가 없었다면 반대로 골랐을 시민 (작은 불꽃 한 번)
function HouseView({
  h,
  playerCity,
  isNight = false,
  pick,
  inspect,
  voteBar,
  freshFlag = false,
  swayed,
  highlight,
  pointed = false,
}: {
  h: House
  playerCity: number
  isNight?: boolean
  pick?: Pick
  inspect?: { onEnter: () => void; onLeave: () => void; onFocus: (e: FocusEvent<SVGGElement>) => void; onBlur: () => void }
  voteBar?: { scale: Scale; me: number; animate: boolean }
  freshFlag?: boolean
  swayed?: boolean
  highlight?: TutorialHighlight | null
  pointed?: boolean
}) {
  const { x, y } = h
  const obs = !isNight ? nextObservationTag(h) : null
  const obsW = obs ? (obs.lit ? 162 : 202) : 0
  const showSuspicion = h.suspicion != null && h.reachable
  const obsY = showSuspicion ? y + 67 : y + 26
  const base = `${houseLabel(h, playerCity)}${swayed ? ', 내 쪽지에 넘어옴' : ''}`
  const isSusPick = pick?.mode === 'suspicion'
  const label = pick
    ? isSusPick
      ? `${base}. 의심선 보기`
      : `${base}${pick.changed ? `, 변동: ${pick.changed.join(', ')}` : ''}. 쪽지 고르기, 지금 ${pick.claim ? decisions[pick.claim] : '없음'}${pick.preview ? `, ${previewText(pick.preview)}` : ''}`
    : base
  const mafia = h.role !== 'citizen'
  const over = h.suspicion != null && h.suspicion >= SUSPICION.threshold
  // 어긋난 쪽지 한 장이면 재판: 막대가 약하게 두근거린다
  const near = !over && h.suspicion != null && h.suspicion >= SUSPICION.threshold - SUSPICION.disagree
  const postX = 2 + 0.96 * SUSPICION.threshold
  const gaugePreview =
    h.suspicion != null && pick?.preview && (pick.preview.next !== h.suspicion || pick.preview.trial)
      ? pick.preview
      : null
  const gaugeLeft = over ? -22 : 0
  const valDigits = h.suspicion != null ? String(h.suspicion).length : 0
  const badgeW = valDigits >= 3 ? 36 : 30
  const curRight = over ? 104 + badgeW : 106 + valDigits * 10.3
  const previewX = curRight + 6
  const previewW = gaugePreview
    ? 16.7 + String(gaugePreview.next).length * 10 + (gaugePreview.trial ? 38 : 0)
    : 0
  const gaugeRight = gaugePreview ? previewX + previewW : curRight
  const gaugeCx = (gaugeLeft + curRight) / 2 // 미리보기 글자는 빼고 잡아 쪽지를 골라도 막대가 움직이지 않게
  const hlHouse = Boolean(pick && pointed)
  const hlWindow = highlight === 'windows'
  const hlSuspicion = highlight === 'suspicion'
  const hlFlag = highlight === 'flags'
  const hlChanged = highlight === 'changed'
  const focusable = Boolean(pick || inspect)
  const delays = voteBar ? voteAnimDelays(voteBar.scale.parts.filter((p) => p.value !== 0).length) : null
  return (
    <g
      className={`vb-house${h.role === 'citizen' && !h.reachable ? ' is-far' : ''}${pick?.open ? ' is-open' : ''}${hlHouse ? ' vb-tut-hl' : ''}`}
      {...(pick
        ? {
            role: 'button',
            tabIndex: 0,
            ...(isSusPick ? { 'aria-pressed': pick.open } : { 'aria-expanded': pick.open }),
            onClick: pick.onOpen,
            onKeyDown: onActivateKey(pick.onOpen),
          }
        : focusable
          ? { role: 'group', tabIndex: 0 }
          : { role: 'img' })}
      onMouseEnter={inspect?.onEnter}
      onMouseLeave={inspect?.onLeave}
      onFocus={inspect?.onFocus}
      onBlur={inspect?.onBlur}
      data-city={h.city}
      aria-label={label}
    >
      <title>{label}</title>
      {focusable && <ellipse className="vb-hl" cx={x} cy={y + 2} rx="62" ry="17" />}
      {hlHouse && <ellipse className="vb-tut-ring" cx={x} cy={y - 30} rx="62" ry="48" filter="url(#vb-rough)" aria-hidden />}
      {h.role === 'player' ? (
        <g filter="url(#vb-rough)" transform={`translate(${x},${y}) scale(.8)`}>
          <use href="#vb-hut-dark" />
        </g>
      ) : (
        <use href={mafia ? '#vb-hut-dark' : '#vb-hut'} x={x} y={y} className="vb-hut-art" filter="url(#vb-rough)" />
      )}
      {h.role === 'citizen' && !h.reachable && !isNight && (
        <g className="vb-far-tag" transform={`translate(${x},${y - 84})`} aria-hidden="true">
          <rect x="-44" y="-11" width="88" height="22" rx="11" strokeWidth="1.5" />
          <text y="4.5" fontSize="13" fontWeight="700" textAnchor="middle">
            직접 못 보냄
          </text>
        </g>
      )}
      {h.role === 'colleague' && (
        <g className="vb-ally-tag" transform={`translate(${x + 14},${y - 80})`} aria-hidden="true">
          <rect x="-48" y="-11" width="96" height="22" rx="11" strokeWidth="1.5" />
          <text y="4.5" fontSize="13" fontWeight="700" textAnchor="middle">
            동료 · 늘 거짓
          </text>
        </g>
      )}
      {h.role === 'player' ? (
        <g>
          <circle cx={x - 52} cy={y - 28} r="15" className="vb-badge is-mafia" strokeWidth="2.5" />
          <text x={x - 52} y={y - 22} fontSize="15.5" fontWeight="700" textAnchor="middle" className="vb-light">
            나
          </text>
        </g>
      ) : (
        <g>
          <circle cx={x - 64} cy={y - 38} r="15" className={`vb-badge${mafia ? ' is-mafia' : ''}`} strokeWidth="2.5" />
          <text x={x - 64} y={y - 32} fontSize="17" fontWeight="700" textAnchor="middle" className={`vb-pencil${mafia ? ' vb-light' : ''}`}>
            {h.city}
          </text>
        </g>
      )}
      {mafia && (
        <text x={x} y={y + 36} fontSize="14.5" fontWeight="700" textAnchor="middle">
          {h.city}번 집{h.role === 'colleague' && ' · 동료'}
        </text>
      )}
      {h.flag && (
        <g transform={`translate(${h.reachable ? x + 28 : x + 46},${h.reachable ? y - 62 : y - 34})`}>
          <g
            key={freshFlag ? `fresh-${h.flag}` : h.flag}
            className={`vb-flag${freshFlag ? ' is-fresh' : ''}${freshFlag && voteBar ? ' after-votes' : ''}${hlFlag ? ' vb-tut-hl' : ''}`}
            style={freshFlag && delays ? ({ '--flag-delay': `${delays.flagDelay}ms` } as CSSProperties) : undefined}
          >
            <use href={`#vb-flag-${h.flag}`} />
            {hlFlag && <rect className="vb-tut-ring" x="-6" y="-61" width="60" height="64" rx="8" aria-hidden />}
          </g>
        </g>
      )}
      {voteBar && <VoteStack x={x} y={y} {...voteBar} />}
      {swayed && (
        <g
          className="vb-spark"
          transform={`translate(${x + 8},${y - 78})`}
          style={delays ? ({ '--spark-delay': `${delays.sparkDelay}ms` } as CSSProperties) : undefined}
          aria-hidden
        >
          <path d="M0 -13 L3.5 -3.5 L13 0 L3.5 3.5 L0 13 L-3.5 3.5 L-13 0 L-3.5 -3.5 Z" />
        </g>
      )}
      {h.lit != null && (
        <g className={hlWindow ? 'vb-window vb-tut-hl' : 'vb-window'}>
          <use href={h.lit ? '#vb-win-on' : '#vb-win-off'} x={x - 18} y={y - 20} filter="url(#vb-rough)" />
          {hlWindow && <rect className="vb-tut-ring" x={x - 32} y={y - 33} width="28" height="26" rx="6" aria-hidden />}
        </g>
      )}
      {showSuspicion && h.suspicion != null && (
        <g
          transform={`translate(${x - gaugeCx},${y + 19})`}
          className={`${over ? 'vb-gauge is-over' : near ? 'vb-gauge is-near' : 'vb-gauge'}${hlSuspicion ? ' vb-tut-hl' : ''}`}
        >
          {hlSuspicion && (
            <rect
              className="vb-tut-ring"
              x={gaugeLeft - 6}
              y="-15"
              width={gaugeRight - gaugeLeft + 12}
              height="48"
              rx="8"
              aria-hidden
            />
          )}
          <rect x="0" y="-5" width="100" height="10" rx="5" fill="#5a3d22" />
          <rect
            className="vb-gauge-fill"
            x="2"
            y="-3"
            width="96"
            height="6"
            rx="3"
            style={{ transform: `scaleX(${Math.min(h.suspicion, 100) / 100})` }}
          />
          {/* 재판 기준 60 말뚝 */}
          <g className="vb-post">
            <path d={`M${postX} -9 V10`} />
            <path d={`M${postX - 5} -9 H${postX + 5}`} />
            <rect x={postX - 31} y="12" width="62" height="19" rx="4" className="vb-post-tag" aria-hidden />
            <text x={postX} y="26.5" fontSize="15" fontWeight="700" textAnchor="middle" className="vb-post-label" aria-hidden>
              재판 {SUSPICION.threshold}
            </text>
          </g>
          {over && (
            <g className="vb-knot" aria-hidden>
              <circle cx="-12" r="10" fill="#a8361f" stroke="#4a1a10" strokeWidth="1.5" />
              <text x="-12" y="5.5" fontSize="15" fontWeight="800" textAnchor="middle" className="vb-light">
                !
              </text>
            </g>
          )}
          {over && <rect x="104" y="-14" width={badgeW} height="26" rx="3" fill="#a8361f" />}
          <text
            x={over ? 104 + badgeW / 2 : 106}
            y="6"
            fontSize="18"
            fontWeight="700"
            textAnchor={over ? 'middle' : undefined}
            className={over ? 'vb-light' : undefined}
          >
            {h.suspicion}
          </text>
          {gaugePreview && (
            <text x={previewX} y="6" fontSize="17.5" fontWeight="700" className={worsens(gaugePreview) ? 'vb-rust' : 'vb-green'}>
              →{gaugePreview.next}
              {gaugePreview.trial && ' 재판'}
            </text>
          )}
        </g>
      )}
      {obs && (
        <g
          className={`vb-obs-tag ${obs.lit ? 'is-lit' : 'is-dim'}${hlWindow ? ' vb-tut-hl' : ''}`}
          transform={`translate(${x},${obsY})`}
          aria-hidden="true"
        >
          <rect x={-obsW / 2} y="-13" width={obsW} height="26" rx="4" strokeWidth="1.8" />
          <use href={obs.lit ? '#vb-win-on' : '#vb-win-off'} transform={`translate(${-obsW / 2 + 12},0) scale(.7)`} />
          <text x="9" y="5.5" fontSize="16" fontWeight="700" textAnchor="middle">
            오늘 밤 관측: {decisions[obs.claim]}
            {!obs.lit && <tspan className="vb-obs-wrong">(틀림)</tspan>}
          </text>
          {hlWindow && <rect className="vb-tut-ring" x={-obsW / 2 - 4} y="-17" width={obsW + 8} height="34" rx="8" />}
        </g>
      )}
      {pick?.claim && <use href={`#vb-note-${pick.claim}`} x={x + 70} y={y - 30} />}
      {pick?.changed && (
        <g
          className={hlChanged ? 'vb-new vb-tut-hl' : 'vb-new'}
          transform={`translate(${x},${y + (h.suspicion != null ? 95 : 56)})`}
          aria-hidden
        >
          <rect x="-92" y="-11.5" width="184" height="23" rx="11.5" />
          <text y="4.5" fontSize="13.5" fontWeight="700" textAnchor="middle" className="vb-light">
            변동: {pick.changed.join('·')}
          </text>
          {hlChanged && <rect className="vb-tut-ring" x="-96" y="-15.5" width="192" height="31" rx="15.5" />}
        </g>
      )}
    </g>
  )
}

// 광장 재판: 투표한 시민의 말이 광장에서 지목한 집으로 실을 잇는다.
// shown: 지금까지 나온 지목 수, verdict: 판정 도장을 찍었는가 (연출 중에는 한 명씩).
// showArrows: 밤 연출 중이거나 낮 상태에서 광장(도장·표 꼬리표)에 마우스·초점이 올라갔을 때만 투표 화살표를 그린다.
// stampMode: 'full'(원래 크기 도장), 'compact'(광장 위 작은 꼬리표), 'dimmed'(의심 선 표시 중 흐린 꼬리표).
function Trial({
  vote,
  houses,
  shown = Infinity,
  verdict = true,
  showArrows,
  stampMode,
  inspect,
}: {
  vote: NonNullable<TurnResult['vote']>
  houses: House[]
  shown?: number
  verdict?: boolean
  showArrows: boolean
  stampMode: TrialStampMode
  inspect?: {
    onEnter: () => void
    onLeave: () => void
    onFocus: (e: FocusEvent<SVGGElement>) => void
    onBlur: () => void
  }
}) {
  const at = (city: number) => houses.find((h) => h.city === city)!
  const ballots = Object.entries(vote.ballots).slice(0, shown)
  const votes = tally(Object.fromEntries(ballots))
  const { full: stamp, compact: compactStamp } = trialStampCopy(vote)
  const stampW = Math.max(STAMP.minW, stamp.length * STAMP.charW + STAMP.padX)
  const stampX = PLAZA.x - stampW / 2
  const pillW = Math.round(Math.max(STAMP_PILL.minW, compactStamp.length * STAMP_PILL.charW + STAMP_PILL.padX))
  const pillX = PLAZA.x - pillW / 2
  const fullStamp = stampMode === 'full'
  // 연출 중에는 지금까지 나온 지목만 읽어 준다
  const label = `광장 재판: ${ballots.map(([from, to]) => `${from}번이 ${to}번 지목`).join(', ')}${
    verdict ? `. 결과 ${stamp}` : ''
  }`
  const stampNode = verdict && (
    <>
      <g
        className={`vb-stamp${vote.caught ? ' is-caught' : ''}${fullStamp ? '' : ' is-collapsed'}`}
        aria-hidden="true"
      >
        <rect x={stampX} y={STAMP.y} width={stampW} height={STAMP.h} rx="3" strokeWidth="2.5" />
        <rect x={stampX + 4} y={STAMP.y + 4} width={stampW - 8} height={STAMP.h - 8} rx="2" fill="none" strokeWidth="1" />
        <text x={PLAZA.x} y={STAMP.y + 21} fontSize="15.5" fontWeight="700" textAnchor="middle">
          {stamp}
        </text>
        <rect className="vb-stamp-ink" x={stampX} y={STAMP.y} width={stampW} height={STAMP.h} rx="3" />
      </g>
      <g
        className={`vb-stamp-pill${vote.caught ? ' is-caught' : ''}${fullStamp ? ' is-hidden' : ''}${stampMode === 'dimmed' ? ' is-dimmed' : ''}`}
        aria-hidden="true"
      >
        <rect x={pillX} y={STAMP_PILL.y} width={pillW} height={STAMP_PILL.h} rx={STAMP_PILL.h / 2} strokeWidth="1.4" />
        <text x={PLAZA.x} y={STAMP_PILL.y + 18} fontSize="15" fontWeight="700" textAnchor="middle">
          {compactStamp}
        </text>
      </g>
    </>
  )
  return (
    <g className="vb-trial" {...(inspect ? {} : { role: 'img', 'aria-label': label })}>
      {!inspect && <title>{label}</title>}
      {showArrows && (
        <g className="vb-trial-arrows" aria-hidden="true">
          {ballots.map(([from, to]) => {
            const v = at(Number(from))
            const t = at(to)
            const d = Math.hypot(v.x - PLAZA.x, v.y - PLAZA.y)
            const px = PLAZA.x + ((v.x - PLAZA.x) / d) * 56
            const py = PLAZA.y + ((v.y - PLAZA.y) / d) * 40
            // 지붕 쪽을 겨눠 화살촉이 집 아래 의심 게이지 숫자를 가리지 않게
            const ty = t.y - 40
            const e = Math.hypot(t.x - px, ty - py)
            const ex = t.x - ((t.x - px) / e) * 50
            const ey = ty - ((ty - py) / e) * 36
            const cx = (px + ex) / 2 + ((ey - py) / e) * 30
            const cy = (py + ey) / 2 - ((ex - px) / e) * 30
            return (
              <g key={from} className="vb-ballot">
                <path d={`M${px} ${py - 21} Q${cx} ${cy} ${ex} ${ey}`} fill="none" stroke="#7a2416" strokeWidth="2.6" strokeDasharray="7 5" markerEnd="url(#vb-arr)" />
                <g transform={`translate(${px},${py})`}>
                  <use href="#vb-pawn" />
                  <text y="-5.2" fontSize="15" fontWeight="700" textAnchor="middle">
                    {from}
                  </text>
                </g>
              </g>
            )
          })}
        </g>
      )}
      {Object.entries(votes).map(([city, n]) => {
        const t = at(Number(city))
        return (
          <g
            key={city}
            className={inspect ? 'vb-trial-tag is-interactive' : 'vb-trial-tag'}
            transform={`translate(${t.x + (t.x > PLAZA.x ? 68 : -110)},${t.y - 20})`}
            fontSize="15"
            fontWeight="700"
            onMouseEnter={inspect?.onEnter}
            onMouseLeave={inspect?.onLeave}
            aria-hidden={inspect ? true : undefined}
          >
            <rect width="42" height="24" rx="3" fill="#7a2416" />
            <text x="21" y="17" textAnchor="middle" className="vb-light">
              {n}표
            </text>
          </g>
        )
      })}
      <g
        {...(inspect
          ? {
              className: 'vb-trial-trigger',
              role: 'img',
              tabIndex: 0,
              'aria-label': label,
              onMouseEnter: inspect.onEnter,
              onMouseLeave: inspect.onLeave,
              onFocus: inspect.onFocus,
              onBlur: inspect.onBlur,
            }
          : {})}
      >
        {inspect && <title>{label}</title>}
        {inspect && <ellipse className="vb-trial-plaza-hit" cx={PLAZA.x} cy={PLAZA.y} rx="72" ry="50" />}
        {stampNode}
      </g>
    </g>
  )
}

// 밤에 오솔길을 따라 각 집으로 가는 말: 내 쪽지(큰 쪽지)와 다른 집의 주장(작은 쪽지).
function Talk({
  result,
  player,
  connection,
}: {
  result: TurnResult
  player: number
  connection: GameState['config']['connection']
}) {
  const notes = talkNotes(player, result, connection).sort((a, b) => Number(a.from === player) - Number(b.from === player)) // 내 쪽지를 맨 위에
  return (
    <g aria-hidden>
      {notes.map((n, i) => (
        <g
          key={`${n.from}-${n.to}`}
          className={n.from === player ? 'vb-fly' : 'vb-fly is-other'} // 다른 주민끼리 오가는 쪽지는 흐리게
          style={{ offsetPath: `path("${n.path}")`, animationDelay: `${Math.min(i * 20, 160)}ms` }} // 출발을 조금씩 엇갈리게
        >
          <use href={`#vb-note-${n.claim}`} transform={n.from === player ? undefined : 'scale(.6)'} />
        </g>
      ))}
    </g>
  )
}

// 집 옆에서 펼쳐지는 쪽지: 대피/잔류와 의심도 변화 미리보기 (명세 1번).
function NoteCard({
  h,
  claim,
  preview,
  onClaim,
  onCardFocusChange,
  highlightSuspicion = false,
}: {
  h: House
  claim?: Claim
  preview: (c: Claim) => Preview | null
  onClaim: (c: Claim) => void
  onCardFocusChange: (focused: boolean) => void
  highlightSuspicion?: boolean
}) {
  const cardW = 192
  const left = h.x < PLAZA.x
  const pEvac = preview('evacuate')
  const pStay = preview('stay')
  const hasPreview = Boolean(pEvac || pStay)
  const hasTrial = Boolean(pEvac?.trial || pStay?.trial)
  const cardH = hasPreview ? (hasTrial ? 98 : 80) : 62
  // 위쪽 집은 점선 이름표(y=228) 위로(하늘 경계 y=106 아래), 아래쪽 집은 광장 아래·내 집 지붕(y=482)·게이지(y>=493) 사이 빈 공간에 놓는다.
  const cx = h.y < 300 ? (left ? h.x + 100 : h.x - 100 - cardW) : 354
  const cy = h.y < 300 ? Math.max(106, Math.min(h.y - 54, 224 - cardH)) : Math.min(396, 474 - cardH)
  return (
    <g transform={`translate(${cx},${cy})`}>
      <g
        className={`vb-card${left ? ' from-left' : ' from-right'}`}
        role="group"
        aria-label={`${h.city}번 집에 보낼 쪽지`}
        onFocus={() => onCardFocusChange(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onCardFocusChange(false)
        }}
      >
        <rect x="4" y="4" width={cardW} height={cardH} rx="2" fill="#2a1a0c" opacity=".25" />
        <rect width={cardW} height={cardH} rx="2" fill="#f6ebcd" stroke="#8a6a3e" strokeWidth="1.5" />
        <circle cx="10" cy="10" r="4.5" fill="#a8361f" stroke="#4a1a10" />
        <text x="20" y="20" fontSize="18" fontWeight="700">
          {h.city}번 집에 보낼 쪽지
        </text>
        {(['evacuate', 'stay'] as const).map((c, i) => {
          const p = c === 'evacuate' ? pEvac : pStay
          const btnX = 14 + i * 86
          return (
            <g key={c}>
              <g
                className={`vb-opt is-${c}${claim === c ? ' is-sel' : ''}`}
                role="button"
                tabIndex={0}
                aria-pressed={claim === c}
                aria-label={`${decisions[c]}${p ? `, ${previewText(p)}` : ''}`}
                onClick={() => onClaim(c)}
                onKeyDown={onActivateKey(() => onClaim(c))}
              >
                <rect x={btnX} y="27" width="78" height="28" rx="3" />
                <text x={btnX + 39} y="47" fontSize="18" fontWeight="700" textAnchor="middle">
                  {decisions[c]}
                </text>
              </g>
              {p && (
                <g fontWeight="700" textAnchor="middle" aria-hidden>
                  <text x={btnX + 39} y="73" fontSize="18" className={worsens(p) ? 'vb-rust' : 'vb-green'}>
                    {p.from}→{p.next}
                  </text>
                  {p.trial && (
                    <text x={btnX + 39} y="91" fontSize="18" className="vb-rust">
                      재판 열림
                    </text>
                  )}
                </g>
              )}
            </g>
          )
        })}
        {highlightSuspicion && hasPreview && (
          <rect className="vb-tut-ring" x="10" y="58" width="172" height={hasTrial ? 37 : 19} rx="5" aria-hidden />
        )}
      </g>
    </g>
  )
}

// 표지판 한 장에 두 줄
const SIGNS: readonly (readonly [string, string])[] = [
  ['1 집 창문의', '불빛부터 봐요'],
  ['2 각 집마다 보낼', '쪽지를 골라요'],
  ['3 쪽지를 비교하는 집엔', '같은 쪽지를 보내요'],
]
const RING_PICK_SIGN: readonly [string, string] = ['2 양옆 두 집에 보낼', '쪽지를 골라요']
const RING_SHARE_SIGN: readonly [string, string] = ['3 비교하는 두 집에', '쪽지가 둘 다 가는지 봐요']
const NEUTRAL_SHARE_SIGN: readonly [string, string] = ['3 다르게 말하면 비교에서', '모순이 드러나요']

// 첫날 안내 표지판 (왼쪽 나무 기둥). 1일째 왼쪽 위 집의 관측 꼬리표(y 291까지)와 아래 집 번호 배지(y 423부터) 사이에 놓는다.
function Signs({ neutralShareSign = false, ring = false }: { neutralShareSign?: boolean; ring?: boolean }) {
  const thirdSign = neutralShareSign ? NEUTRAL_SHARE_SIGN : ring ? RING_SHARE_SIGN : SIGNS[2]
  const signs = [SIGNS[0], ring ? RING_PICK_SIGN : SIGNS[1], thirdSign]
  const ariaLabel = `첫날 안내: ${signs.map(([a, b]) => `${a} ${b}`).join(', ')}`
  return (
    <g fontSize="14" fontWeight="700" role="img" aria-label={ariaLabel}>
      <rect x="74" y="298" width="9" height="122" fill="#5a3d22" filter="url(#vb-rough)" />
      <text x="12" y="294" className="vb-sign-title">
        첫날 안내
      </text>
      {signs.map(([first, second], i) => (
        <g key={first} className="vb-sign" style={{ animationDelay: `${80 + i * 80}ms` }}>
          <path
            d={`M8 ${303 + i * 39} H166 L176 ${320.5 + i * 39} L166 ${338 + i * 39} H8 Z`}
            fill="#c99a5b"
            stroke="#4a3119"
            strokeWidth="2"
            filter="url(#vb-rough)"
          />
          <text x="13" y={317 + i * 39}>
            {first}
          </text>
          <text x="13" y={333 + i * 39}>
            {second}
          </text>
        </g>
      ))}
    </g>
  )
}

// 튜토리얼 행동 단계(집 누르기): 안내 대상 집 옆의 빈 풀밭에 손그림 화살표와 "여기를 눌러 보세요" 쪽지를 놓는다.
function HousePointer({ target }: { target: House }) {
  const left = target.x < PLAZA.x
  const top = left && target.y < PLAZA.y
  const noteX = left ? 24 : 700
  const noteY = top ? 314 : 346
  const noteW = 176
  const noteH = 38
  const fold = 12
  const dx = left ? '4px' : '-4px'
  const dy = top ? '-4px' : '4px'
  const arrowD = left
    ? top
      ? 'M 160 309 Q 184 288 206 266 M 192 267 L 207 265 L 204 280'
      : 'M 160 389 Q 184 408 206 424 M 192 422 L 207 425 L 203 410'
    : 'M 740 389 Q 716 408 694 424 M 708 422 L 693 425 L 697 410'
  return (
    <g className="vb-tut-pointer" aria-hidden="true">
      <g filter="url(#vb-rough)">
        <path
          d={`M${noteX} ${noteY} H${noteX + noteW - fold} L${noteX + noteW} ${noteY + fold} V${noteY + noteH} H${noteX} Z`}
          fill="#f6ebcd"
          stroke="#a8361f"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path
          d={`M${noteX + noteW - fold} ${noteY} V${noteY + fold} H${noteX + noteW}`}
          fill="#e4d2a6"
          stroke="#a8361f"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </g>
      <text
        x={noteX + (noteW - fold / 2) / 2}
        y={noteY + 25}
        fontSize="18"
        fontWeight="700"
        textAnchor="middle"
        className="vb-pencil-sm"
      >
        여기를 눌러 보세요
      </text>
      <g className="vb-tut-arrow" style={{ '--dx': dx, '--dy': dy } as CSSProperties}>
        <path
          d={arrowD}
          fill="none"
          stroke="#7a2416"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#vb-rough)"
        />
      </g>
    </g>
  )
}

function ContradictionKnot({ x, y, label, text, title }: { x: number; y: number; label: string; text: string; title?: boolean }) {
  return (
    <g role="img" aria-label={label}>
      {title && <title>{label}</title>}
      <g className="vb-knot">
        <use href="#vb-knot" x={x} y={y} />
      </g>
      <rect x={x - 54} y={y - 52} width="108" height="26" rx="4" fill="#f6ebcd" stroke="#a8361f" strokeWidth="1.5" />
      <text x={x} y={y - 33} fontSize="18" fontWeight="700" textAnchor="middle" className="vb-rust">
        {text}
      </text>
    </g>
  )
}

// 시민 집에 마우스를 올리거나 초점을 맞추면 그 주민이 다른 집(나 포함)을 의심하는 정도를 손그림 선과 꼬리표로 보여 준다.
function SuspicionLines({ links }: { links: SuspicionLink[] }) {
  if (links.length === 0) return null
  return (
    <g className="vb-sus-links" aria-hidden="true">
      {links.map((link) => {
        const over = link.value >= SUSPICION.threshold
        const w = link.value >= 100 ? 44 : 36
        return (
          <g key={`${link.from}-${link.to}`} className={over ? 'vb-sus-link is-over' : 'vb-sus-link'}>
            <path
              d={link.path}
              className="vb-sus-path"
              strokeWidth={link.strokeWidth}
              markerEnd="url(#vb-sus-arr)"
              filter="url(#vb-rough)"
            />
            <g transform={`translate(${link.labelX},${link.labelY})`} className="vb-sus-tag">
              <rect x={-w / 2} y="-12" width={w} height="24" rx="12" strokeWidth={over ? 2 : 1.6} />
              <text y="5.5" fontSize="15" fontWeight="700" textAnchor="middle">
                {link.value}
              </text>
            </g>
          </g>
        )
      })}
    </g>
  )
}

type NotePicker = {
  claims: Record<string, Claim>
  onClaim: (city: number, claim: Claim) => void
  ruled: boolean // 7.6 규칙 시민일 때만 의심도 미리보기
}

// 밤 연출 중인 단계. prev는 지난 턴 결과 (깃발·의심도가 바뀌기 전 모습).
type Stage = { phase: Phase; ballots: number; decided: number; prev: TurnResult | null }

// 숲속 마을 보드 (명세 2번). result가 없으면 1턴 전, 있으면 그 턴이 끝난 상태를 그린다.
// picker가 있으면 집을 눌러 다음 턴에 할 말을 고른다 (명세 1번).
// stage가 있으면 그 턴의 밤을 단계별로 보여 준다 (밤 → 쪽지 → 깃발 → 의심 → 재판 → 판정 → 다음 날).
export function VillageBoard({
  state,
  result,
  picker,
  stage,
  scales = {},
  swayed = [],
  highlight = null,
  hideSigns = false,
  neutralShareSign = false,
  suspicionMode = false,
  zoomed = false,
  onCardOpen,
  boardRef,
}: {
  state: GameState
  result: TurnResult | null
  picker?: NotePicker
  stage?: Stage
  scales?: Record<number, Scale> // ③ 주민 결정 표 줄에 쓸 실제 저울 값 (citizenScales)
  swayed?: number[] // 내 쪽지가 결정을 뒤집은 시민 (citizenScales)
  highlight?: TutorialHighlight | null // 튜토리얼 강조 대상 이름
  hideSigns?: boolean // 튜토리얼에서는 첫날 안내 표지판을 숨긴다
  neutralShareSign?: boolean // 시나리오 요령과 충돌하지 않게 3번 표지판을 규칙 사실로 바꾼다
  suspicionMode?: boolean // 터치/좁은 화면 의심선 보기 모드: 집 탭 시 쪽지 카드 대신 의심선을 표시한다
  zoomed?: boolean // 좁은 화면 크게 보기(680px 가로 스크롤) 상태
  onCardOpen?: (city: number | null) => void
  boardRef?: RefObject<SVGSVGElement | null>
}) {
  const [open, setOpen] = useState<number | null>(null)
  const [prevHighlight, setPrevHighlight] = useState(highlight)
  const [hovered, setHovered] = useState<number | null>(null)
  const [focused, setFocused] = useState<number | null>(null)
  const [pinned, setPinned] = useState<number | null>(null)
  const [prevSuspicionMode, setPrevSuspicionMode] = useState(suspicionMode)
  const [trialHovered, setTrialHovered] = useState(false)
  const [trialFocused, setTrialFocused] = useState(false)
  const night = result && stage && stage.phase !== 'day' ? { ...stage, result } : null
  const inspectScope = `${state.game_id}-${Boolean(night)}-${result?.turn ?? 0}`
  const [prevInspectScope, setPrevInspectScope] = useState(inspectScope)
  if (prevHighlight !== highlight) {
    setPrevHighlight(highlight)
    // 쪽지 비교(share) 안내로 넘어가면 중앙 점선을 가리지 않게 카드를 접는다.
    if (highlight === 'share') setOpen(null)
  }
  if (prevSuspicionMode !== suspicionMode) {
    setPrevSuspicionMode(suspicionMode)
    if (suspicionMode) {
      setOpen(null)
    } else {
      setPinned(null)
    }
  }
  if (prevInspectScope !== inspectScope) {
    setPrevInspectScope(inspectScope)
    setOpen(null)
    setHovered(null)
    setFocused(null)
    setPinned(null)
    setTrialHovered(false)
    setTrialFocused(false)
  }
  const svg = useRef<SVGSVGElement>(null)
  const assignSvg = (node: SVGSVGElement | null) => {
    svg.current = node
    if (boardRef) boardRef.current = node
  }
  const last = useRef<number | null>(null)
  const cardFocused = useRef(false)
  // 쪽지가 열리면 첫 선택 버튼으로 포커스를 옮기고, 좁은 화면 가로 스크롤 보드에서는 카드가 가운데 보이게 맞춘다.
  useEffect(() => {
    if (open != null) {
      last.current = open
      const frame = svg.current?.parentElement
      const hScroll = Boolean(frame && frame.scrollWidth > frame.clientWidth)
      svg.current?.querySelector<SVGElement>('.vb-opt')?.focus(hScroll ? { preventScroll: true } : undefined)
      const card = svg.current?.querySelector<SVGGElement>('.vb-card')
      if (card && frame && hScroll) {
        const cardRect = card.getBoundingClientRect()
        const frameRect = frame.getBoundingClientRect()
        const targetLeft = frame.scrollLeft + (cardRect.left - frameRect.left) - (frameRect.width - cardRect.width) / 2
        frame.scrollTo({ left: Math.max(0, targetLeft), behavior: 'auto' })
      }
    } else if (last.current != null) {
      if (cardFocused.current) {
        svg.current?.querySelector<SVGElement>(`.vb-house[data-city="${last.current}"]`)?.focus()
      }
      cardFocused.current = false
      last.current = null
    }
  }, [open])
  // 선택창과 집·튜토리얼 말풍선·오늘 밤 저울·보드 도구 바깥을 누르면(터치 포함) 접는다. 집 클릭은 기존 토글이 처리한다.
  useEffect(() => {
    if (open == null) return
    const close = (e: MouseEvent) => {
      if (!(e.target as Element).closest('.vb-card, .vb-house, .tut-box, .vl-tonight, .gm-board-tools')) setOpen(null)
    }
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [open])
  const at = (p: Phase) => !night || reached(night.phase, p)
  const turn = night ? night.result.turn - 1 : (result?.turn ?? state.turn)
  const houses = night
    ? stagedHouses(state, night.prev, night.result, night.phase, night.decided)
    : villageHouses(state, result)
  const showTurnSharing = Boolean(!picker && result)
  const pairs = (showTurnSharing ? result!.sharing.map((s) => s.pair) : result ? result.next_share_pairs : state.next_share_pairs) ?? []
  const clashes = picker ? clashingPairs(pairs, picker.claims) : []
  // 연출 중(의심 단계 이후)과 결과·지난 턴 보기에서 모순이 들킨 쌍 (내가 두 집에 다른 말을 했다)
  const caught =
    showTurnSharing && at('suspicion')
      ? result!.sharing.filter((s) => s.contradictions.some((c) => c.city === state.player_city)).map((s) => s.pair)
      : []
  const redPairs = [...clashes, ...caught]
  const red = (a: number, b: number) => redPairs.some(([x, y]) => x === a && y === b)
  const sortedPairs = [...pairs].sort((p, q) => Number(red(p[0], p[1])) - Number(red(q[0], q[1])))
  const pairLabel = pairs.map(([a, b]) => `${a}번 집과 ${b}번 집${red(a, b) ? '(모순)' : ''}`).join(', ')
  const pastSharing = showTurnSharing && !night
  const badgeText = shareBadgeLabel(
    pairs.length,
    redPairs.length,
    state.config.share_mode,
    state.config.citizen_type,
    pastSharing,
  )
  const isAllShare = state.config.share_mode === 'all' && pairs.length > 1
  const shareTag =
    badgeText && pairs.length === 1
      ? { pos: pairMid(state.player_city, pairs[0][0], pairs[0][1]), label: badgeText, w: 164 }
      : badgeText && pairs.length > 1
        ? {
            pos: [PLAZA.x, PLAZA.y - 22] as const,
            label: badgeText,
            w: redPairs.length > 0 ? (state.config.citizen_type === 'ai' ? 216 : 304) : 164,
          }
        : null
  const preview = (h: House, claim?: Claim) =>
    picker?.ruled && claim ? suspicionPreview(h, claim, pairs, picker.claims) : null
  const changed = picker && result ? changedHouses(result) : {}
  const opened = picker ? houses.find((h) => h.city === open && h.reachable) : undefined
  // 집 누르기 안내 단계에서는 한 집(왼쪽 위 우선)만 가리켜 화면에 움직이는 요소를 하나로 유지한다.
  const pointerTarget =
    highlight === 'houses' && picker && !opened
      ? (houses.find((h) => h.slot === 2 && h.reachable) ??
        houses.find((h) => h.slot === 1 && h.reachable) ??
        houses.find((h) => h.slot === 4 && h.reachable) ??
        null)
      : null
  const pointerCity = pointerTarget?.city ?? null
  // 좁은 화면 크게 보기(가로 스크롤) 전환 시 열린 카드·튜토리얼 가리킴 집·보드 가운데 순으로 맞춘다.
  useEffect(() => {
    const frame = svg.current?.parentElement
    if (!frame) return
    if (!zoomed) {
      frame.scrollTo({ left: 0, behavior: 'auto' })
      return
    }
    if (frame.scrollWidth <= frame.clientWidth) return
    const focusEl =
      svg.current?.querySelector<SVGGElement>('.vb-card') ??
      (pointerCity != null ? svg.current?.querySelector<SVGGElement>(`.vb-house[data-city="${pointerCity}"]`) : null)
    if (focusEl) {
      const rect = focusEl.getBoundingClientRect()
      const frameRect = frame.getBoundingClientRect()
      const targetLeft = frame.scrollLeft + (rect.left - frameRect.left) - (frameRect.width - rect.width) / 2
      frame.scrollTo({ left: Math.max(0, targetLeft), behavior: 'auto' })
    } else {
      frame.scrollTo({ left: Math.round((frame.scrollWidth - frame.clientWidth) / 2), behavior: 'auto' })
    }
  }, [zoomed, state.game_id, pointerCity])
  const openCity = opened?.city ?? null
  const canInspectTrial = !night && !highlight && !opened
  const [prevCanInspectTrial, setPrevCanInspectTrial] = useState(canInspectTrial)
  if (prevCanInspectTrial !== canInspectTrial) {
    setPrevCanInspectTrial(canInspectTrial)
    if (!canInspectTrial) {
      setTrialHovered(false)
      setTrialFocused(false)
    }
  }
  // 의심선 보기 모드가 켜졌을 때 선택된 집이 없으면 의심도가 있는 첫 시민 집을 바로 보여 준다.
  const defaultPinned =
    suspicionMode && !night
      ? (houses
          .filter((h) => h.role === 'citizen' && h.suspicions && Object.values(h.suspicions).some((v) => v > 0))
          .sort(
            (a, b) =>
              Math.max(0, ...Object.values(b.suspicions ?? {})) - Math.max(0, ...Object.values(a.suspicions ?? {})) ||
              a.city - b.city,
          )[0]?.city ?? null)
      : null
  const inspected = suspicionMode ? (pinned ?? defaultPinned) : (hovered ?? focused)
  const activeSuspicionLinks =
    !night && (!highlight || suspicionMode) && !opened && inspected != null ? suspicionLinks(houses, inspected) : []
  const currentStampMode = trialStampMode({
    isNight: Boolean(night),
    trialInspect: trialHovered || trialFocused,
    hasSuspicionLines: activeSuspicionLinks.length > 0,
    hasHighlight: Boolean(highlight),
    hasOpenCard: Boolean(opened),
  })
  useEffect(() => {
    onCardOpen?.(openCity)
  }, [openCity, onCardOpen])
  return (
    <svg
      ref={assignSvg}
      tabIndex={-1}
      className={night ? 'vb-board is-playing' : 'vb-board'}
      viewBox="0 0 900 698"
      role="group"
      aria-label={turn === 0 ? '1일째 낮 마을 보드' : `${turn}일째 밤 뒤 마을 보드`}
      onKeyDown={(e) => e.key === 'Escape' && setOpen(null)}
    >
      <Defs />
      <Ground ring={state.config.connection === 'ring' || state.config.share_mode === 'all'} />
      <Calendar turn={turn} over={!night && (result?.game_over ?? false)} total={gameTurns(state.config)} />
      <BoardLegend />
      <Sky danger={state.truth === 'danger'} highlighted={highlight === 'sky'} />
      {night && <rect className="vb-night" width="900" height="598" />}
      {night && (
        // 단계 이름표: 하늘 왼쪽. key로 단계마다 다시 페이드. 스크린리더는 마을 이야기(live)가 읽는다
        <g key={night.phase} className="vb-phase" aria-hidden>
          <rect x="12" y="16" width={28 + PHASE_LABEL[night.phase].length * 14} height="28" rx="14" fill="#2b1a0c" opacity=".85" />
          <text x="26" y="35" fontSize="15" fontWeight="700" className="vb-light">
            {PHASE_LABEL[night.phase]}
          </text>
        </g>
      )}
      {pairs.length > 0 && (
        <g
          className={`vb-share${isAllShare ? ' is-all' : ''}${highlight === 'share' ? ' vb-tut-hl' : ''}`}
          role="img"
          aria-label={`${badgeText}: ${pairLabel}`}
        >
          <title>{`${badgeText}: ${pairLabel}`}</title>
          {sortedPairs.map(([a, b]) => {
            const d = isAllShare ? allSharePath(state.player_city, a, b) : sharePath(state.player_city, a, b)
            return (
              <g key={`${a}-${b}`} className={red(a, b) ? 'is-clash' : undefined}>
                <path d={d} className="vb-share-glow" />
                <path d={d} className="vb-share-back" />
                <path d={d} className="vb-share-line" />
              </g>
            )
          })}
        </g>
      )}
      <text x={PLAZA.x} y={PLAZA.y + 5} fontSize="15" fontWeight="700" textAnchor="middle" className="vb-plaza-label" aria-hidden>
        광장
      </text>
      {picker && turn === 0 && !hideSigns && (
        <Signs neutralShareSign={neutralShareSign} ring={state.config.connection === 'ring'} />
      )}
      {houses.map((h) => {
        const inFlags = night?.phase === 'flags' && h.order > 0
        const decided = !night || reached(night.phase, 'suspicion') || (inFlags && h.order <= night.decided)
        const activeDeciding = Boolean(inFlags && (night.decided === Infinity || h.order === night.decided))
        const scale = scales[h.city]
        const hasSuspicion =
          h.role === 'citizen' && h.suspicions != null && Object.values(h.suspicions).some((v) => v > 0)
        return (
          <HouseView
            key={h.city}
            h={h}
            playerCity={state.player_city}
            isNight={Boolean(night)}
            voteBar={
              inFlags && h.order <= night.decided && scale
                ? { scale, me: state.player_city, animate: activeDeciding }
                : undefined
            }
            freshFlag={activeDeciding}
            swayed={decided && swayed.includes(h.city)}
            highlight={highlight}
            pointed={pointerTarget?.city === h.city}
            inspect={
              !night && hasSuspicion
                ? {
                    onEnter: () => setHovered(h.city),
                    onLeave: () => setHovered((cur) => (cur === h.city ? null : cur)),
                    onFocus: (e) => {
                      if (e.currentTarget.matches(':focus-visible')) setFocused(h.city)
                    },
                    onBlur: () => setFocused((cur) => (cur === h.city ? null : cur)),
                  }
                : undefined
            }
            pick={
              suspicionMode && !night && hasSuspicion
                ? {
                    mode: 'suspicion',
                    claim: picker?.claims[h.city],
                    open: inspected === h.city,
                    preview: null,
                    onOpen: () => {
                      setOpen(null)
                      setPinned(h.city)
                    },
                  }
                : picker && h.reachable
                  ? {
                      mode: 'note',
                      claim: picker.claims[h.city],
                      open: open === h.city,
                      preview: preview(h, picker.claims[h.city]),
                      changed: changed[h.city],
                      onOpen: () => setOpen(open === h.city ? null : h.city),
                    }
                  : undefined
            }
          />
        )
      })}
      {pointerTarget && <HousePointer target={pointerTarget} />}
      {night && at('notes') && (
        <Talk result={night.result} player={state.player_city} connection={state.config.connection} />
      )}
      {pairs.length === 1 &&
        caught.map(([a, b]) => {
          const [mx, my] = pairMid(state.player_city, a, b)
          const knot = contradictionKnotCopy(state.config.citizen_type, 'caught', a, b)
          return <ContradictionKnot key={`${a}-${b}`} x={mx} y={my} label={knot.label} text={knot.text} />
        })}
      {result?.vote && at('trial') && (
        <Trial
          vote={result.vote}
          houses={houses}
          shown={night?.ballots}
          verdict={at('verdict')}
          showArrows={currentStampMode === 'full'}
          stampMode={currentStampMode}
          inspect={
            canInspectTrial
              ? {
                  onEnter: () => setTrialHovered(true),
                  onLeave: () => setTrialHovered(false),
                  onFocus: (e) => {
                    if (e.currentTarget.matches(':focus-visible')) setTrialFocused(true)
                  },
                  onBlur: () => setTrialFocused(false),
                }
              : undefined
          }
        />
      )}
      {activeSuspicionLinks.length > 0 && <SuspicionLines links={activeSuspicionLinks} />}
      {shareTag && (
        <g
          className={`vb-share-tag-layer${redPairs.length > 0 ? ' is-clash' : ''}${highlight === 'share' ? ' vb-tut-hl' : ''}`}
          aria-hidden="true"
        >
          <g className="vb-share-tag">
            <rect x={shareTag.pos[0] - shareTag.w / 2} y={shareTag.pos[1] - 80} width={shareTag.w} height="25" rx="12.5" strokeWidth="1.5" />
            <text x={shareTag.pos[0]} y={shareTag.pos[1] - 62.5} fontSize="14.5" fontWeight="700" textAnchor="middle">
              {shareTag.label}
            </text>
          </g>
        </g>
      )}
      {pairs.length === 1 &&
        clashes.map(([a, b]) => {
          const [mx, my] = pairMid(state.player_city, a, b)
          const knot = contradictionKnotCopy(state.config.citizen_type, 'clashes', a, b)
          return <ContradictionKnot key={`${a}-${b}`} x={mx} y={my} label={knot.label} text={knot.text} title />
        })}
      {opened && picker && (
        <NoteCard
          key={opened.city}
          h={opened}
          claim={picker.claims[opened.city]}
          preview={(c) => preview(opened, c)}
          onClaim={(c) => picker.onClaim(opened.city, c)}
          onCardFocusChange={(hasFocus) => {
            cardFocused.current = hasFocus
          }}
          highlightSuspicion={highlight === 'suspicion'}
        />
      )}
    </svg>
  )
}
