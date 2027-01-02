import { TanStackDevtools } from '@tanstack/react-devtools'
import { createRootRoute, HeadContent, ScriptOnce, Scripts } from '@tanstack/react-router'
import { Outlet } from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'

import { ThemeProvider } from '@repo/ui/hooks/use-theme'
import { getThemeInitScript } from '@repo/ui/lib/theme-init'
import { CrtTerminal } from '../components/crt/crt-terminal'

import appCss from '../app.css?url'
import katexCss from 'katex/dist/katex.min.css?url'

const META_TITLE = 'Kyle Truong | k9.dev'
const META_DESCRIPTION = '$ whoami'
const META_IMAGE = 'https://k9.dev/api/og'

const NOT_FOUND_TITLE = 'Not Found | k9.dev'
const NOT_FOUND_DESCRIPTION = 'cd: ???'
const NOT_FOUND_IMAGE = 'https://k9.dev/api/og/404'

const Route = createRootRoute({
  component: RootLayout,
  head: ({ match }) => {
    // oxlint-disable-next-line eslint/no-underscore-dangle
    const isNotFound = match._notFound === true
    const title = isNotFound ? NOT_FOUND_TITLE : META_TITLE
    const description = isNotFound ? NOT_FOUND_DESCRIPTION : META_DESCRIPTION
    const image = isNotFound ? NOT_FOUND_IMAGE : META_IMAGE

    return {
      links: [
        {
          href: '/favicon-019bbe63-6224-702c-b772-f8d95a8798eb.ico',
          rel: 'icon',
          sizes: 'any',
        },
        {
          href: '/icon-019bbe59-dc79-70a0-b45c-168ac56c0bbf.svg',
          rel: 'icon',
          type: 'image/svg+xml',
        },
        {
          href: '/apple-touch-icon.png',
          rel: 'apple-touch-icon',
        },
        {
          href: '/site.webmanifest',
          rel: 'manifest',
        },
        {
          href: 'https://fonts.googleapis.com',
          rel: 'preconnect',
        },
        {
          crossOrigin: 'anonymous',
          href: 'https://fonts.gstatic.com',
          rel: 'preconnect',
        },
        {
          href: 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:ital,wght@0,200..800;1,200..800&family=Geist+Mono:wght@100..900&display=swap',
          rel: 'stylesheet',
        },
        {
          href: appCss,
          rel: 'stylesheet',
        },
        {
          href: katexCss,
          rel: 'stylesheet',
        },
      ],
      meta: [
        {
          charSet: 'utf-8',
        },
        {
          content: 'width=device-width, initial-scale=1',
          name: 'viewport',
        },
        {
          title,
        },
        {
          content: description,
          name: 'description',
        },
        {
          content: title,
          property: 'og:title',
        },
        {
          content: description,
          property: 'og:description',
        },
        {
          content: image,
          property: 'og:image',
        },
        {
          content: 'https://k9.dev',
          property: 'og:url',
        },
        {
          content: 'website',
          property: 'og:type',
        },
        {
          content: title,
          name: 'twitter:title',
        },
        {
          content: description,
          name: 'twitter:description',
        },
        {
          content: image,
          name: 'twitter:image',
        },
        {
          content: 'summary_large_image',
          name: 'twitter:card',
        },
        {
          content: '@kyletruong',
          name: 'twitter:site',
        },
      ],
    }
  },
  shellComponent: RootDocument,
})

function RootLayout() {
  return (
    <main className='px-2 relative min-h-dvh pt-(--header) [--header:20vh] dark:[--header:clamp(11rem,min(30vh,60vw),16rem)]'>
      <div
        aria-hidden='true'
        className='right-0 left-0 pointer-events-none absolute top-(--header) border-t-2 border-dashed border-foreground/20'
      />
      <div
        aria-hidden='true'
        className='top-0 bottom-0 pointer-events-none absolute left-1/2 w-full max-w-[calc(80ch+2rem)] -translate-x-1/2 overflow-hidden'
      >
        <div className='top-0 bottom-0 left-0 absolute border-l-2 border-dashed border-foreground/20' />
        <div className='top-0 bottom-0 right-0 absolute border-r-2 border-dashed border-foreground/20' />
        <CrtTerminal className='inset-x-4 top-3 absolute hidden h-[calc(var(--header)-1.5rem)] w-[calc(100%-2rem)] dark:block' />
      </div>
      <div className='mt-4 relative z-10 mx-auto w-full max-w-[80ch]'>
        <Outlet />
      </div>
    </main>
  )
}

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang='en' suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <ScriptOnce>{getThemeInitScript()}</ScriptOnce>
        <ThemeProvider>{children}</ThemeProvider>
        <TanStackDevtools
          config={{
            inspectHotkey: ['Alt', 'Shift'],
            openHotkey: ['CtrlOrMeta', 'i'],
            position: 'bottom-right',
          }}
          plugins={[
            {
              name: 'Tanstack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}

export { Route }
