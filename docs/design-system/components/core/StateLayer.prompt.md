M3 state-layer overlay plus the useInteraction hook and focusRing helper used by every interactive component.

```jsx
const {hover,focus,pressed,handlers}=useInteraction(); <button {...handlers}><StateLayer hover={hover} focus={focus} pressed={pressed}/></button>
```

Opacities: hover .08 · focus .10 · pressed .10 · dragged .16.
