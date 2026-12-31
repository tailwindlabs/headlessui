import { defineComponent, type PropType } from 'vue'
import { render } from '../utils/render'

export enum Features {
  // The default, no features.
  None = 1 << 0,

  // Whether the element should be focusable or not.
  Focusable = 1 << 1,

  // Whether it should be completely hidden, even to assistive technologies.
  Hidden = 1 << 2,
}

export let Hidden = defineComponent({
  name: 'Hidden',
  props: {
    as: { type: [Object, String], default: 'div' },
    features: { type: Number as PropType<Features>, default: Features.None },
  },
  setup(props, { slots, attrs }) {
    return () => {
      let { features, ...theirProps } = props
      let isFocusable = (features & Features.Focusable) === Features.Focusable
      let ourProps = {
        // @ts-ignore
        'aria-hidden': isFocusable ? true : theirProps['aria-hidden'] ?? undefined,
        hidden: (features & Features.Hidden) === Features.Hidden ? true : undefined,
        style: {
          position: 'fixed',
          top: 1,
          left: 1,
          width: 1,
          height: 0,
          padding: 0,
          margin: -1,
          overflow: 'hidden',
          clip: 'rect(0, 0, 0, 0)',
          whiteSpace: 'nowrap',
          borderWidth: '0',
          ...(isFocusable && { pointerEvents: 'none' }),
          ...((features & Features.Hidden) === Features.Hidden &&
            !isFocusable && {
              display: 'none',
            }),
        },
      }

      return render({
        ourProps,
        theirProps,
        slot: {},
        attrs,
        slots,
        name: 'Hidden',
      })
    }
  },
})
