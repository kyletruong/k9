import { CatchBoundary } from '@tanstack/react-router'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'

type Visibility = 'unseen' | 'visible' | 'hidden'

const BouncingCubeScene = lazy(async () => {
  const { BouncingCubeScene: Scene } = await import('./bouncing-cube')
  return { default: Scene }
})

const neverReset = () => null
const renderNothing = () => null

function HeaderCube({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [visibility, setVisibility] = useState<Visibility>('unseen')

  useEffect(() => {
    if (!ref.current) {
      return undefined
    }
    const observer = new IntersectionObserver((entries) => {
      const isVisible = entries.at(-1)?.isIntersecting ?? false
      setVisibility((previous) => {
        if (isVisible) {
          return 'visible'
        }
        return previous === 'unseen' ? 'unseen' : 'hidden'
      })
    })
    observer.observe(ref.current)
    return () => {
      observer.disconnect()
    }
  }, [])

  return (
    <div ref={ref} className={className}>
      {visibility !== 'unseen' && (
        <CatchBoundary errorComponent={renderNothing} getResetKey={neverReset}>
          <Suspense fallback={null}>
            <BouncingCubeScene active={visibility === 'visible'} />
          </Suspense>
        </CatchBoundary>
      )}
    </div>
  )
}

export { HeaderCube }
