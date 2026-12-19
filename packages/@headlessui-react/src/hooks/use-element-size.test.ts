import { act, renderHook } from '@testing-library/react'
import { useElementSize } from './use-element-size'

afterEach(() => jest.restoreAllMocks())

it('measures as soon as enabled and tracks later changes until disabled', () => {
  let frames: FrameRequestCallback[] = []
  let schedule = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.push(callback)
    return frames.length
  })
  let cancel = jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

  let element = document.createElement('div')
  let width = 220
  let measure = jest.spyOn(element, 'getBoundingClientRect').mockImplementation(() => ({
    x: 0,
    y: 0,
    top: 0,
    right: width,
    bottom: 40,
    left: 0,
    width,
    height: 40,
    toJSON() {},
  }))
  let initialProps: { enabled: boolean; element: HTMLElement | null } = {
    enabled: false,
    element: null,
  }
  let { result, rerender, unmount } = renderHook(
    ({ enabled, element }) => useElementSize(enabled, element, true),
    { initialProps }
  )

  expect(result.current).toEqual({ width: '0px', height: '0px' })
  rerender({ enabled: false, element })
  expect(measure).not.toHaveBeenCalled()
  expect(schedule).not.toHaveBeenCalled()

  rerender({ enabled: true, element })
  expect(measure).toHaveBeenCalledTimes(1)
  expect(schedule).toHaveBeenCalledTimes(1)
  expect(result.current).toEqual({ width: '220px', height: '40px' })

  width = 275
  act(() => frames[0](0))
  expect(measure).toHaveBeenCalledTimes(2)
  expect(schedule).toHaveBeenCalledTimes(2)
  expect(result.current).toEqual({ width: '275px', height: '40px' })

  rerender({ enabled: false, element })
  expect(cancel).toHaveBeenCalledWith(2)
  expect(measure).toHaveBeenCalledTimes(2)

  width = 240
  rerender({ enabled: true, element })
  expect(result.current).toEqual({ width: '240px', height: '40px' })
  expect(schedule).toHaveBeenCalledTimes(3)
  unmount()
  expect(cancel).toHaveBeenCalledWith(3)
})
