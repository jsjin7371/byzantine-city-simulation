import type { Experiment, ExperimentConfig } from '../experimentsApi'
import { fieldLabels } from '../experimentForm'
import { configValueText } from './results/resultLabels'

// 결과 탐색의 상세 설정에 보여주는 항목과 순서. 도시 수는 config 밖의 최상위 값이다.
const fields: (keyof ExperimentConfig | 'n_cities')[] = [
  'n_cities',
  'turns',
  'sensor_error',
  'drop_rate',
  'flip_rate',
  'byzantine_count',
  'seed',
]

export function ExperimentConfigValues({ experiment }: { experiment: Experiment | null }) {
  // 실험을 아직 선택하지 않았으면 값 대신 '—'를 표시한다.
  return (
    <dl className="config-values">
      {fields.map((key) => (
        <div key={key}>
          <dt>
            {fieldLabels[key]}
            {key === 'byzantine_count' && experiment && ` (${experiment.n_cities}개 중)`}
          </dt>
          <dd>
            {!experiment
              ? '—'
              : key === 'n_cities'
                ? experiment.n_cities
                : configValueText(experiment.config, key)}
          </dd>
        </div>
      ))}
    </dl>
  )
}
