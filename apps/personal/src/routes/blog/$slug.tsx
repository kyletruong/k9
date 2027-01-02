import { createFileRoute, notFound } from '@tanstack/react-router'
import type { ComponentType } from 'react'

import { TerminalPanel } from '@repo/ui/components/terminal-panel'
import { ThemeSwitcher } from '@repo/ui/components/theme-switcher'
import { mdxComponents } from '../../components/mdx-components'
import { blogFontPreload } from '../../lib/blog-font'
import { getVisiblePostBySlug } from '../../lib/posts'
import { PromptTitle } from '../../lib/prompt-title'

type MdxModule = {
  default: ComponentType<{ components?: typeof mdxComponents }>
}

const postModules = import.meta.glob<MdxModule>('../../content/blog/**/*.mdx', {
  eager: true,
})

// oxlint-disable-next-line eslint/sort-keys -- tanstack-router expects route property order.
const Route = createFileRoute('/blog/$slug')({
  component: BlogPost,
  loader: ({ params }) => {
    const post = getVisiblePostBySlug(params.slug)
    if (!post) {
      throw notFound()
    }
    return post
  },
  head: ({ params }) => {
    const post = getVisiblePostBySlug(params.slug)
    if (!post) return {}
    const title = `${post.title} | k9.dev`
    const description = post.description ?? ''
    const image = `https://k9.dev/api/og/blog/${post.slug}`
    return {
      links: [blogFontPreload],
      meta: [
        { title },
        { content: description, name: 'description' },
        { content: title, property: 'og:title' },
        { content: description, property: 'og:description' },
        { content: image, property: 'og:image' },
        { content: `https://k9.dev/blog/${post.slug}`, property: 'og:url' },
        { content: 'article', property: 'og:type' },
        { content: title, name: 'twitter:title' },
        { content: description, name: 'twitter:description' },
        { content: image, name: 'twitter:image' },
      ],
    }
  },
})

function BlogPost() {
  const post = Route.useLoaderData()
  const moduleKey = `../../content/blog/${post.slug}.mdx`
  const mod = postModules[moduleKey]

  if (!mod) {
    throw notFound()
  }

  const MDXComponent = mod.default
  const fullCommand = `cat ${post.slug}.md`
  const mobileCommand = fullCommand.length > 24 ? `${fullCommand.slice(0, 23)}…` : fullCommand

  return (
    <TerminalPanel
      className='w-full'
      headerActions={<ThemeSwitcher />}
      promptTitle={
        <PromptTitle
          command={fullCommand}
          mobileCommand={mobileCommand}
          path='/blog'
          allPathsClickable
        />
      }
      showCursor
    >
      <article className='prose dark:prose-invert font-blog max-w-none'>
        <h1>{post.title}</h1>
        <p className='-mt-8 -mb-8 text-gray-500 dark:text-gray-400'>
          <time dateTime={post.date.toISOString()}>
            {post.date.toLocaleDateString('en-US', {
              day: 'numeric',
              month: 'long',
              timeZone: 'UTC',
              year: 'numeric',
            })}
          </time>
        </p>
        <MDXComponent components={mdxComponents} />
      </article>
    </TerminalPanel>
  )
}

export { Route }
