import normalUrl from '@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2?url'

const BLOG_FONT_FAMILY = '"Atkinson Hyperlegible Next Variable"'
const LATIN_SUBSET_SAMPLE = 'a'

const blogFontPreload = {
  as: 'font',
  crossOrigin: 'anonymous' as const,
  href: normalUrl,
  rel: 'preload',
  type: 'font/woff2',
}

function loadBlogFont() {
  for (const style of ['normal', 'italic']) {
    document.fonts.load(`${style} 1em ${BLOG_FONT_FAMILY}`, LATIN_SUBSET_SAMPLE).catch(() => [])
  }
}

export { blogFontPreload, loadBlogFont }
