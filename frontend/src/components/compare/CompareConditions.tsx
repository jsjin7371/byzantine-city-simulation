import type { ComparisonExperiment, ExperimentConfig } from '../../experimentsApi'
import { fieldLabels, settingFields } from '../../experimentForm'
import { configValueText as configValue } from '../results/resultLabels'

// 입력 화면과 같은 순서로 비교한다.
// 도시 수는 config 밖의 값이라 아래에서 합친다.
type ConditionKey = keyof ExperimentConfig | 'n_cities'
const configKeys: ConditionKey[] = [...settingFields.map((field) => field.name), 'seed']
const configFields = configKeys.map((key) => [key, fieldLabels[key]] as const)

export function CompareConditions({
  visible,
  cityCounts,
}: {
  visible: ComparisonExperiment[] | null
  cityCounts: number[]
}) {
  const configs = visible?.map((row, i) => ({ ...row.config, n_cities: cityCounts[i] }))
  const delta = visible?.every((row) => row.mean_accuracy != null)
    ? Number(((visible[1].mean_accuracy! - visible[0].mean_accuracy!) * 100).toFixed(2))
    : null
  const differences = configs
    ? configFields.filter(([key]) => configs[0][key] !== configs[1][key])
    : []
  return (
    <>
      <div className="cp-summary-row">
        <div className="cp-delta">
          <span>평균 차이 · B − A</span>
          <strong data-testid="mean-delta">
            {delta === null ? '—' : `${delta > 0 ? '+' : ''}${delta}%p`}
          </strong>
        </div>
      </div>
      <div className="cp-conditions">
        <span>
          {visible
            ? differences.length
              ? `다른 조건 ${differences.length}개: ${differences.map(([, label]) => label).join(', ')}`
              : '모든 설정값이 같습니다.'
            : '실험 조건을 비교할 수 있습니다.'}
        </span>
        <details>
          <summary>설정 나란히 보기</summary>
          <div className="cp-config">
            <table>
              <thead>
                <tr>
                  <th>설정</th>
                  <th>실험 A</th>
                  <th>실험 B</th>
                  <th>차이</th>
                </tr>
              </thead>
              <tbody>
                {configFields.map(([key, label]) => (
                  <tr
                    key={key}
                    data-different={
                      configs ? configs[0][key] !== configs[1][key] : false
                    }
                  >
                    <th>{label}</th>
                    {[0, 1].map((i) => (
                      <td key={i}>{!configs
                          ? '—'
                          : key === 'n_cities'
                            ? configs[i].n_cities
                            : configValue(configs[i], key)}</td>
                    ))}
                    <td>
                      {configs
                        ? configs[0][key] !== configs[1][key]
                          ? '다름'
                          : '같음'
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>같은 Seed도 조건에 따라 난수 사용 과정이 달라질 수 있습니다.</p>
          </div>
        </details>
      </div>
      <p className="cp-caution">
        정확도 차이는 관측된 결과입니다. 조건·Seed가 다르면 특정 설정의 효과로 단정할 수 없습니다.
      </p>
    </>
  )
}
