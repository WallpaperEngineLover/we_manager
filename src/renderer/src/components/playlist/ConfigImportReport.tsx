import PlaylistImportReport from './PlaylistImportReport'
import { closeConfigImportReport, useConfigImportReport } from '../../hooks/useWeConfigImport'

export default function ConfigImportReport() {
  const report = useConfigImportReport()
  return report && <PlaylistImportReport report={report} onClose={closeConfigImportReport} />
}
