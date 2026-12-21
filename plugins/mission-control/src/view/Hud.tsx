import { Fuel, Target, Trophy } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { formatUsd, plural } from '../game/format'
import styles from './Hud.module.css'

/** What the HUD reads: today's points against the best day and the goal, the multiplier, and what the field burns. */
export interface HudState {
  points: number
  best: number
  goal: number
  saves: number
  multiplier: number
  working: number
  /** A live wait has crashed: the combo is broken until it is answered. */
  crashed: boolean
  /** Dollars an hour across every satellite with a measured burn; null while none has one yet. */
  burnPerHour: number | null
  runaways: number
}

export interface HudProps {
  hud: HudState
  /** The sound control (SoundToggle), at the top of the right corner. */
  sound?: ReactNode
  /** Sets the daily goal. */
  onGoal(goal: number): void
}

/** How long a rise in today's points shows beside them ("+14"). */
export const GAIN_MS = 2_400

/** The least and most a daily goal can be. */
export const GOAL_MIN = 10
export const GOAL_MAX = 100_000

/** A multiplier as a game shows it: "x1.4". */
export const formatMultiplier = (m: number): string => `x${m.toFixed(1)}`

/** How far today's points are toward the goal, 0 to 1 (full at or past it). */
export const goalProgress = (points: number, goal: number): number => (goal <= 0 ? 1 : Math.min(1, Math.max(0, points / goal)))

/** Dollars an hour as the fuel readout says it: "$12/h". */
export const formatBurn = (usdPerHour: number): string => `${formatUsd(usdPerHour)}/h`

/** A readout's label: a small icon and its name. */
function Label({ icon, children }: { icon: ReactNode; children: string }) {
  return (
    <span className={`body-xs ${styles.label}`}>
      {icon}
      {children}
    </span>
  )
}

/** One HUD readout: its label over a big number, with a small word beside it, and anything more under them. */
function Readout(props: { icon: ReactNode; label: string; value: string; detail?: ReactNode; tone?: string; children?: ReactNode }) {
  const { icon, label, value, detail, tone = '', children } = props
  return (
    <div className={styles.readout} role="group" aria-label={label}>
      <Label icon={icon}>{label}</Label>
      <span className={styles.figure}>
        <span className={`title-lg ${tone} ${styles.value}`}>{value}</span>
        {detail}
      </span>
      {children}
    </div>
  )
}

/** The last rise in today's points, for GAIN_MS (a new rise replaces it); a fall (a new day) shows nothing. */
function usePointsGain(points: number): { amount: number; id: number } | null {
  const [last, setLast] = useState(points)
  const [gain, setGain] = useState<{ amount: number; id: number } | null>(null)
  if (points !== last) {
    setLast(points)
    setGain(points > last ? { amount: points - last, id: (gain?.id ?? 0) + 1 } : null)
  }
  useEffect(() => {
    if (!gain) return
    const timer = setTimeout(() => setGain(null), GAIN_MS)
    return () => clearTimeout(timer)
  }, [gain])
  return gain
}

/** The goal under today's points: a bar toward it, and the goal itself, which a click turns into a field to change it. */
function Goal({ points, goal, onGoal }: { points: number; goal: number; onGoal(goal: number): void }) {
  const [editing, setEditing] = useState<string | null>(null)
  const progress = goalProgress(points, goal)
  const commit = () => {
    const next = Math.round(Number(editing))
    if (editing !== null && Number.isFinite(next) && next >= GOAL_MIN && next <= GOAL_MAX) onGoal(next)
    setEditing(null)
  }
  return (
    <>
      <div
        role="meter"
        aria-label="Points against today's goal"
        aria-valuemin={0}
        aria-valuemax={goal}
        aria-valuenow={Math.min(points, goal)}
        aria-valuetext={`${points} of ${goal}`}
        className={styles.track}
        data-reached={progress >= 1 || undefined}
        style={{ '--progress': progress } as CSSProperties}
      >
        <span className={styles.fill} />
      </div>
      {editing === null ? (
        <button type="button" className={`body-xs tertiary ${styles.goal}`} aria-label={`Daily goal ${goal}, change it`} onClick={() => setEditing(String(goal))}>
          <Target size={12} aria-hidden />
          {progress >= 1 ? `Goal of ${goal} reached` : `Goal ${goal}`}
        </button>
      ) : (
        <input
          className={`body-xs ${styles.goalInput}`}
          type="number"
          aria-label="Daily goal"
          min={GOAL_MIN}
          max={GOAL_MAX}
          step={10}
          autoFocus
          value={editing}
          onChange={(e) => setEditing(e.currentTarget.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
            if (e.key === 'Escape') setEditing(null)
          }}
        />
      )}
    </>
  )
}

/**
 * The HUD: two plates down the stage's right edge. At the top, under the speaker (`sound`), is Today: the points against
 * the best day (with what the last look added), the bar toward the daily goal, today's saves, and whether a crashed wait
 * broke the combo (the multiplier itself is on the planet). At the bottom is Fuel: what the satellites burn between them
 * at API list price, with how many burn as runaways. Fuel adds nothing to points.
 */
export function Hud({ hud, sound, onGoal }: HudProps) {
  const gain = usePointsGain(hud.points)
  return (
    <section className={styles.hud} aria-label="Score">
      <div className={styles.corner} data-corner="right">
        {sound}
        <Readout
          icon={<Trophy size={12} aria-hidden />}
          label="Today"
          value={String(hud.points)}
          detail={
            <>
              <span aria-live="polite" className={styles.gainSlot}>
                {gain && <span key={gain.id} className={`body-sm success ${styles.gain}`}>{`+${gain.amount}`}</span>}
              </span>
              {hud.best > 0 && <span className="body-sm">{`Best ${hud.best}`}</span>}
            </>
          }
        >
          <Goal points={hud.points} goal={hud.goal} onGoal={onGoal} />
          {hud.saves > 0 && <span className="body-xs tertiary">{plural(hud.saves, 'save', 'saves')}</span>}
          {hud.crashed && <span className="body-xs destructive">Combo broken: a wait crashed</span>}
        </Readout>
      </div>
      <div className={styles.corner}>
        <Readout
          icon={<Fuel size={12} aria-hidden />}
          label="Fuel"
          value={hud.burnPerHour === null ? '--' : formatBurn(hud.burnPerHour)}
          tone={hud.runaways > 0 ? 'warning' : ''}
          detail={hud.runaways > 0 ? <span className="body-sm warning">{plural(hud.runaways, 'runaway', 'runaways')}</span> : undefined}
        >
          <span className="body-xs tertiary">At API list price</span>
        </Readout>
      </div>
    </section>
  )
}

/** On the planet, where you are: the multiplier points earn at now (lilac once above 1) and how many satellites work. */
export function Planet({ hud }: { hud: HudState }) {
  return (
    <div className={styles.planet} role="group" aria-label="In the air" data-combo={hud.multiplier > 1 || undefined}>
      <span className={`title-sm ${styles.value}`} aria-label={`Multiplier ${formatMultiplier(hud.multiplier)}`}>
        {formatMultiplier(hud.multiplier)}
      </span>
      <span className="body-xs">{`${hud.working} working`}</span>
    </div>
  )
}
