import { useRef, useState, type MutableRefObject } from 'react'
import { disposables } from '../utils/disposables'
import { useDisposables } from './use-disposables'
import { useFlags } from './use-flags'
import { useIsoMorphicEffect } from './use-iso-morphic-effect'

if (
  typeof process !== 'undefined' &&
  typeof globalThis !== 'undefined' &&
  typeof Element !== 'undefined' &&
  // Strange string concatenation is on purpose to prevent `esbuild` from
  // replacing `process.env.NODE_ENV` with `production` in the build output,
  // eliminating this whole branch.
  process?.env?.['NODE' + '_' + 'ENV'] === 'test'
) {
  if (typeof Element?.prototype?.getAnimations === 'undefined') {
    Element.prototype.getAnimations = function getAnimationsPolyfill() {
      console.warn(
        [
          'Headless UI has polyfilled `Element.prototype.getAnimations` for your tests.',
          'Please install a proper polyfill e.g. `jsdom-testing-mocks`, to silence these warnings.',
          '',
          'Example usage:',
          '```js',
          "import { mockAnimationsApi } from 'jsdom-testing-mocks'",
          'mockAnimationsApi()',
          '```',
        ].join('\n')
      )

      return []
    }
  }
}

/**
 * ```
 * ┌──────┐                │        ┌──────────────┐
 * │Closed│                │        │Closed        │
 * └──────┘                │        └──────────────┘
 * ┌──────┐┌──────┐┌──────┐│┌──────┐┌──────┐┌──────┐
 * │Frame ││Frame ││Frame │││Frame ││Frame ││Frame │
 * └──────┘└──────┘└──────┘│└──────┘└──────┘└──────┘
 * ┌──────────────────────┐│┌──────────────────────┐
 * │Enter                 │││Leave                 │
 * └──────────────────────┘│└──────────────────────┘
 * ┌──────────────────────┐│┌──────────────────────┐
 * │Transition            │││Transition            │
 * ├──────────────────────┘│└──────────────────────┘
 * │
 * └─ Applied when `Enter` or `Leave` is applied.
 * ```
 */
enum TransitionState {
  None = 0,

  Closed = 1 << 0,

  Enter = 1 << 1,
  Leave = 1 << 2,
}

type TransitionData = {
  closed?: boolean
  enter?: boolean
  leave?: boolean
  transition?: boolean
}

export function transitionDataAttributes(data: TransitionData) {
  let attributes: Record<string, string> = {}
  for (let key in data) {
    if (data[key as keyof TransitionData] === true) {
      attributes[`data-${key}`] = ''
    }
  }
  return attributes
}

export function useTransition(
  enabled: boolean,
  element: HTMLElement | null,
  show: boolean,
  events?: {
    start?: (show: boolean) => void
    end?: (show: boolean) => void
  }
): [visible: boolean, data: TransitionData] {
  let [visible, setVisible] = useState(show)

  let { hasFlag, addFlag, removeFlag } = useFlags(
    enabled && visible ? TransitionState.Enter | TransitionState.Closed : TransitionState.None
  )
  let inFlight = useRef(false)
  let cancelledRef = useRef(false)

  let d = useDisposables()

  useIsoMorphicEffect(() => {
    if (!enabled) return

    if (show) {
      setVisible(true)
    }

    if (!element) {
      if (show) {
        addFlag(TransitionState.Enter | TransitionState.Closed)
      }
      return
    }

    events?.start?.(show)

    return transition(element, {
      inFlight,
      prepare() {
        if (cancelledRef.current) {
          // Cancelled a cancellation, we're back to the original state.
          cancelledRef.current = false
        } else {
          // If we were already in-flight, then we want to cancel the current
          // transition.
          cancelledRef.current = inFlight.current
        }

        inFlight.current = true

        if (cancelledRef.current) return

        if (show) {
          addFlag(TransitionState.Enter | TransitionState.Closed)
          removeFlag(TransitionState.Leave)
        } else {
          addFlag(TransitionState.Leave)
          removeFlag(TransitionState.Enter)
        }
      },
      run() {
        if (cancelledRef.current) {
          // If we cancelled a transition, then the `show` state is going to
          // be inverted already, but that doesn't mean we have to go to that
          // new state.
          //
          // What we actually want is to revert to the "idle" state (the
          // stable state where an `Enter` transitions to, and a `Leave`
          // transitions from.)
          //
          // Because of this, it might look like we are swapping the flags in
          // the following branches, but that's not the case.
          if (show) {
            removeFlag(TransitionState.Enter | TransitionState.Closed)
            addFlag(TransitionState.Leave)
          } else {
            removeFlag(TransitionState.Leave)
            addFlag(TransitionState.Enter | TransitionState.Closed)
          }
        } else {
          if (show) {
            removeFlag(TransitionState.Closed)
          } else {
            addFlag(TransitionState.Closed)
          }
        }
      },
      done() {
        if (cancelledRef.current) {
          if (hasPendingTransitions(element)) {
            return
          }
        }

        inFlight.current = false

        removeFlag(TransitionState.Enter | TransitionState.Leave | TransitionState.Closed)

        if (!show) {
          setVisible(false)
        }

        events?.end?.(show)
      },
    })
  }, [enabled, show, element, d])

  if (!enabled) {
    return [
      show,
      {
        closed: undefined,
        enter: undefined,
        leave: undefined,
        transition: undefined,
      },
    ] as const
  }

  return [
    visible,
    {
      closed: hasFlag(TransitionState.Closed),
      enter: hasFlag(TransitionState.Enter),
      leave: hasFlag(TransitionState.Leave),
      transition: hasFlag(TransitionState.Enter) || hasFlag(TransitionState.Leave),
    },
  ] as const
}

function transition(
  node: HTMLElement,
  {
    prepare,
    run,
    done,
    inFlight,
  }: {
    prepare: () => void
    run: () => void
    done: () => void
    inFlight: MutableRefObject<boolean>
  }
) {
  let d = disposables()

  // Prepare the transitions by ensuring that all the "before" classes are
  // applied and flushed to the DOM.
  prepareTransition(node, {
    prepare,
    inFlight,
  })

  // This is a workaround for a bug in all major browsers.
  //
  // 1. When an element is just mounted
  // 2. And you apply a transition to it (e.g.: via a class)
  // 3. And you're using `getComputedStyle` and read any returned value
  // 4. Then the `transition` immediately jumps to the end state
  //
  // This means that no transition happens at all. To fix this, we delay the
  // actual transition by one frame.
  d.nextFrame(() => {
    // Remember what the element looked like _before_ we start the transition.
    // This allows us to detect whether React already committed the new classes
    // to the DOM, or whether we are still looking at a stale element.
    let before = transitionStateOf(node)

    // Initiate the transition by applying the new classes.
    run()

    // Wait for the transition, once the transition is complete we can cleanup.
    // We wait for a frame such that the browser has time to flush the changes
    // to the DOM.
    d.requestAnimationFrame(() => {
      d.add(waitForTransition(node, before, done))
    })
  })

  return d.dispose
}

// The amount of extra frames we are willing to wait for a transition to show
// up before we assume that the element doesn't transition at all.
const MAX_TRANSITION_FRAMES = 2

function getTransitions(node: HTMLElement) {
  return node.getAnimations?.().filter((animation) => animation instanceof CSSTransition) ?? []
}

function transitionStateOf(node: HTMLElement) {
  return [
    node.getAttribute('data-closed'),
    node.getAttribute('data-enter'),
    node.getAttribute('data-leave'),
  ].join('|')
}

function waitForTransition(node: HTMLElement | null, before: string, done: () => void) {
  let d = disposables()
  if (!node) return d.dispose

  let cancelled = false
  d.add(() => {
    cancelled = true
  })

  function check(node: HTMLElement, frames: number) {
    if (cancelled) return

    let transitions = getTransitions(node)

    // Wait for all the transitions to complete.
    if (transitions.length > 0) {
      Promise.allSettled(transitions.map((transition) => transition.finished)).then(() => {
        if (!cancelled) {
          done()
        }
      })
      return
    }

    // If there are no transitions, we can stop early. However, the element
    // might still look exactly like it did before we started the transition.
    // In that case React didn't commit the new classes to the DOM yet, which
    // can happen when the main thread is busy and the commit happens _after_
    // the frame we just checked in. Keep looking for a limited amount of
    // frames before we conclude that there is nothing to wait for.
    if (transitionStateOf(node) !== before || frames <= 0) {
      done()
      return
    }

    d.nextFrame(() => check(node, frames - 1))
  }

  check(node, MAX_TRANSITION_FRAMES)

  return d.dispose
}

function prepareTransition(
  node: HTMLElement,
  { inFlight, prepare }: { inFlight?: MutableRefObject<boolean>; prepare: () => void }
) {
  // If we are already transitioning, then we don't need to force cancel the
  // current transition (by triggering a reflow).
  if (inFlight?.current) {
    prepare()
    return
  }

  let previous = node.style.transition

  // Force cancel current transition
  node.style.transition = 'none'

  prepare()

  // Trigger a reflow, flushing the CSS changes
  node.offsetHeight

  // Reset the transition to what it was before
  node.style.transition = previous
}

function hasPendingTransitions(node: HTMLElement) {
  let animations = node.getAnimations?.() ?? []

  return animations.some((animation) => {
    return animation instanceof CSSTransition && animation.playState !== 'finished'
  })
}
