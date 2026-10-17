import DotLoader from '@/components/DotLoader'

export default function Loading() {
  return <div className="grid min-h-[60vh] place-items-center p-8"><DotLoader size={72} label="Loading workspace…" /></div>
}
