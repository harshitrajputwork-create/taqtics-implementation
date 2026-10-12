import ReportDownloadButton from '../../ReportDownloadButton'

export default function PrintButton({ clientName }: { clientName: string }) {
  return <ReportDownloadButton clientName={clientName} report='journey-report' />
}
