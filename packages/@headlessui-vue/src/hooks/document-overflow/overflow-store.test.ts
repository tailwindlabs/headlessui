import { overflows, type MetaFn } from './overflow-store'

jest.mock('../../utils/platform', () => ({ isIOS: () => true }))

let pushed = new Set<MetaFn>()

function push(meta: MetaFn) {
  pushed.add(meta)
  overflows.dispatch('PUSH', document, meta)
}

function pop(meta: MetaFn) {
  pushed.delete(meta)
  overflows.dispatch('POP', document, meta)
}

function createContainer() {
  let container = document.createElement('div')
  let child = document.createElement('span')
  container.appendChild(child)
  document.body.appendChild(container)

  let meta: MetaFn = (meta) => ({ containers: [...(meta.containers ?? []), () => [container]] })

  return { container, child, meta }
}

function touch(el: HTMLElement) {
  el.dispatchEvent(new Event('touchstart', { bubbles: true }))
}

// The iOS scroll locking logic is setup in a micro task
function nextFrame() {
  return new Promise((resolve) => setTimeout(resolve))
}

afterEach(() => {
  for (let meta of pushed) pop(meta)
  document.body.innerHTML = ''
})

describe('iOS scroll locking', () => {
  it('should allow touch scrolling inside containers that are added while the document is already locked', async () => {
    let a = createContainer()
    let b = createContainer()

    push(a.meta)
    await nextFrame()

    push(b.meta)

    touch(b.child)

    expect(b.child.style.touchAction).not.toBe('none')
    expect(b.container.style.overscrollBehavior).toBe('contain')
  })

  it('should not allow touch scrolling inside containers that are removed while the document is still locked', async () => {
    let a = createContainer()
    let b = createContainer()

    push(a.meta)
    await nextFrame()

    push(b.meta)
    pop(a.meta)

    touch(a.child)

    expect(a.child.style.touchAction).toBe('none')
    expect(a.container.style.overscrollBehavior).not.toBe('contain')
  })
})
