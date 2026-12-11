// Odanın hangi köşeye baktığı ve hangi ruh hâlinde olduğu: ekranlar yazar, <Room> okur.
import { useSyncExternalStore } from 'react'
import type { RoomMood, RoomView } from './RoomScene'

interface RoomState { view: RoomView; mood: RoomMood; cameraOn: boolean }
let state: RoomState = { view: 'intro', mood: 'off', cameraOn: false }
const subs = new Set<() => void>()

export function setRoom(patch: Partial<RoomState>) {
  const next = { ...state, ...patch }
  if (next.view === state.view && next.mood === state.mood && next.cameraOn === state.cameraOn) return
  state = next
  subs.forEach((f) => f())
}

export function useRoom(): RoomState {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => state)
}
