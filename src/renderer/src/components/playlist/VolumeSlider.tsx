import { useState } from 'react'
import RangeInput from '../common/RangeInput'

/** Saved when the slider is let go: every save writes all playlists and refetches them */
export default function VolumeSlider({ value, onSave }: { value: number; onSave: (volume: number) => Promise<void> }) {
  const [live, setLive] = useState<{ volume: number } | null>(null)

  function commit(volume: number) {
    const mine = { volume }
    setLive(mine)
    void onSave(volume).catch(console.error).finally(() => { setLive((cur) => (cur === mine ? null : cur)) })
  }

  return (
    <>
      <span className="flex w-24">
        <RangeInput min={0} max={100} value={live?.volume ?? value} onLive={(volume) => { setLive({ volume }) }} onCommit={commit} />
      </span>
      <span className="w-8 text-gray-300">{live?.volume ?? value}</span>
    </>
  )
}
