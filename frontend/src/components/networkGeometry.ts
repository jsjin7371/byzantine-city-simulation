// 설정 화면과 결과·비교 화면의 도시 네트워크가 함께 쓰는 도시 번호와 좌표 계산.
export type Point = { x: number; y: number }

export const cityIds = (count: number) => Array.from({ length: count }, (_, i) => i + 1)

// 도시는 원형으로 연결된다. 왼쪽은 앞 번호, 오른쪽은 다음 번호이며 양 끝은 서로 이어진다.
export const neighbours = (city: number, count: number) => ({
  left: city === 1 ? count : city - 1,
  right: city === count ? 1 : city + 1,
})

// 1번 도시를 맨 위에 두고 시계 방향으로 정다각형 꼭짓점을 도시 수만큼 만든다.
// radiusX를 주면 가로로만 벌린 타원 위에 놓는다.
export function pentagonPoints(center: Point, radius: number, count: number, radiusX = radius): Point[] {
  const step = 360 / count
  return cityIds(count).map((_, i) => ({
    x: center.x + radiusX * Math.cos(((-90 + i * step) * Math.PI) / 180),
    y: center.y + radius * Math.sin(((-90 + i * step) * Math.PI) / 180),
  }))
}

// 6개부터는 정다각형이면 이웃 도시 상자가 겹칠 수 있어, 상자 사이에 화살표가 보일 만큼 떨어지도록 가로 반지름을 넓힌다.
export function spreadRadius(radius: number, width: number, nodeWidth: number, count: number) {
  if (count <= 5) return radius
  const needed = (nodeWidth + 40) / Math.sin((2 * Math.PI) / count)
  return Math.max(radius, Math.min(needed, (width - nodeWidth) / 2 - 8))
}

// a에서 b로 가는 선이 a를 중심으로 한 사각형(반너비·반높이) 경계를 나가는 지점.
export function clip(a: Point, b: Point, halfWidth: number, halfHeight: number): Point {
  const dx = b.x - a.x,
    dy = b.y - a.y
  const t = Math.min(
    halfWidth / Math.max(Math.abs(dx), 0.0001),
    halfHeight / Math.max(Math.abs(dy), 0.0001),
  )
  return { x: a.x + dx * t, y: a.y + dy * t }
}
