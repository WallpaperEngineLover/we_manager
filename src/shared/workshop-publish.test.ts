import { describe, expect, it } from 'vitest'
import {
  draftFrom,
  formTextProblems,
  genresOf,
  isBlocking,
  isGenreName,
  problemsFor,
  percentOf,
  publishedIdOf,
  ratingTag,
  stageOfStatus,
  resolutionTagFor,
  tagsFor,
  typeTag,
  type PublishFolderFacts
} from './workshop-publish'

const folder = (over: Partial<PublishFolderFacts> = {}): PublishFolderFacts => ({
  project: {
    title: 'Nice video',
    type: 'video',
    file: 'clip.mp4',
    preview: 'preview.jpg',
    contentrating: 'Everyone',
    tags: ['Anime', 'Relaxing']
  },
  files: ['project.json', 'clip.mp4', 'preview.jpg'],
  sizes: { 'project.json': 300, 'clip.mp4': 5_000_000, 'preview.jpg': 40_000 },
  width: 1920,
  height: 1080,
  insideWorkshopContent: false,
  ...over
})

describe('workshop publish', () => {
  it('spells type and rating the Workshop way, whatever case project.json used', () => {
    expect(typeTag('scene')).toBe('Scene')
    expect(typeTag('Video')).toBe('Video')
    expect(typeTag('gizmo')).toBe('')
    expect(ratingTag('questionable')).toBe('Questionable')
    expect(ratingTag(undefined)).toBe('')
  })

  it('names the resolution tags of WE and falls back to Other resolution', () => {
    expect(resolutionTagFor(1920, 1080)).toBe('1920 x 1080')
    expect(resolutionTagFor(3440, 1440)).toBe('Ultrawide 3440 x 1440')
    expect(resolutionTagFor(1080, 1920)).toBe('Portrait 1080 x 1920')
    expect(resolutionTagFor(1234, 777)).toBe('Other resolution')
    expect(resolutionTagFor(undefined, undefined)).toBe('Dynamic resolution')
  })

  it('keeps only genre tags of project.json', () => {
    expect(genresOf({ tags: ['Anime', 'scene', 'Everyone', '1920 x 1080', 'Workshop', 'anime', 'a,b', 'Game'] })).toEqual([
      'Anime',
      'Game'
    ])
    expect(genresOf(null)).toEqual([])
    expect(genresOf({ tags: 'Anime' })).toEqual([])
  })

  it('sends type, rating, resolution and genres once each', () => {
    const draft = draftFrom(folder())
    expect(tagsFor(draft)).toEqual(['Video', 'Everyone', '1920 x 1080', 'Anime', 'Relaxing'])
    expect(tagsFor({ type: 'Scene', rating: '', resolution: '', genres: ['scene', 'Game'] })).toEqual(['Scene', 'Game'])
  })

  it('accepts a complete video folder', () => {
    const facts = folder()
    expect(problemsFor(facts, draftFrom(facts)).filter((p) => p.level === 'error')).toEqual([])
  })

  it('refuses what Steam or WE would refuse', () => {
    const codes = (facts: PublishFolderFacts): string[] =>
      problemsFor(facts, draftFrom(facts)).filter((p) => p.level === 'error').map((p) => p.code)

    expect(codes(folder({ project: null }))).toEqual(['no-project'])
    expect(codes(folder({ project: { type: 'video', file: 'clip.mp4', preview: 'preview.jpg' } }))).toEqual(['no-title'])
    expect(codes(folder({ files: ['project.json', 'preview.jpg'] }))).toEqual(['file-missing'])
    expect(codes(folder({ files: ['project.json', 'clip.mp4'] }))).toEqual(['preview-missing'])
    expect(codes(folder({ sizes: { 'clip.mp4': 5, 'preview.jpg': 2_000_000 } }))).toEqual(['preview-large'])
    expect(codes(folder({ sizes: { 'clip.mp4': 5 * 1024 ** 3, 'preview.jpg': 5 } }))).toEqual(['video-large'])

    // the original editor refuses application wallpapers, and a Web item of 2.97 GB or more that holds programs or archives
    const web = (over: Partial<PublishFolderFacts> = {}, project: Record<string, unknown> = {}): PublishFolderFacts =>
      folder({
        project: { title: 'Page', type: 'web', file: 'index.html', preview: 'preview.jpg', contentrating: 'Everyone', tags: ['Anime'], ...project },
        files: ['project.json', 'index.html', 'preview.jpg', 'data/tool.exe'],
        sizes: { 'index.html': 5, 'preview.jpg': 5, 'data/tool.exe': 3_000_000_000 },
        ...over
      })
    expect(codes(folder({ project: { title: 'App', type: 'application', file: 'app.exe', preview: 'preview.jpg' }, files: ['project.json', 'app.exe', 'preview.jpg'] }))).toContain('application')
    expect(codes(web({}, { tags: ['Anime', 'Application'] }))).toContain('application')
    expect(codes(web())).toEqual(['application'])
    expect(codes(web({ sizes: { 'index.html': 5, 'preview.jpg': 5, 'data/tool.exe': 2_900_000_000 } }))).toEqual([])
    expect(codes(web({ files: ['project.json', 'index.html', 'preview.jpg', 'data/clip.mp4'] }))).toEqual([])
    expect(codes(web({ files: ['project.json', 'index.html', 'preview.jpg', 'DATA.ZIP'] }))).toEqual(['application'])
    expect(codes(folder({ insideWorkshopContent: true }))).toEqual(['inside-workshop'])
    expect(codes(folder({ files: ['project.json', 'clip.mp4', 'preview.jpg', '.clip.optimizing.mp4'] }))).toEqual(['optimizing'])
    expect(codes(folder({ files: ['project.json', 'clip.mp4', 'preview.jpg', 'my.optimizing.mp4'] }))).toEqual([])
    expect(codes(folder({ project: { title: 'x', type: 'video', file: '../clip.mp4', preview: 'preview.jpg' } }))).toEqual(['no-file'])
    expect(codes(folder({ project: { title: 'x', type: 'unknown', file: 'clip.mp4', preview: 'preview.jpg' } }))).toEqual(['no-type'])
    expect(codes(folder({ project: { title: 'é'.repeat(70), type: 'video', file: 'clip.mp4', preview: 'preview.jpg' } }))).toEqual([
      'title-long'
    ])
  })

  it('judges the title and description on the form, they do not block by themselves', () => {
    const facts = folder({ project: { type: 'video', file: 'clip.mp4', preview: 'preview.jpg' } })
    const problems = problemsFor(facts, draftFrom(facts))
    expect(problems.some((p) => p.code === 'no-title')).toBe(true)
    expect(problems.filter(isBlocking)).toEqual([])
    expect(formTextProblems('  ', '').map((p) => p.code)).toEqual(['no-title'])
    expect(formTextProblems('Nice', 'about it')).toEqual([])
    expect(formTextProblems('é'.repeat(65), '').map((p) => p.code)).toEqual(['title-long'])
    expect(formTextProblems('x', 'a'.repeat(8001)).map((p) => p.code)).toEqual(['description-long'])
    expect(problemsFor(folder({ insideWorkshopContent: true }), draftFrom(folder())).filter(isBlocking).map((p) => p.code)).toEqual(['inside-workshop'])
  })

  it('keeps the tags the Workshop reserves out of the genres', () => {
    expect(isGenreName('Anime')).toBe(true)
    for (const name of ['', 'a, b', 'Scene', 'mature', '1920 x 1080', 'Workshop']) expect(isGenreName(name)).toBe(false)
  })

  it('warns about an earlier id and a missing genre without stopping', () => {
    const facts = folder({
      project: { title: 'x', type: 'scene', file: 'scene.json', preview: 'preview.jpg', workshopid: '123456', tags: [] },
      files: ['project.json', 'scene.json', 'preview.jpg']
    })
    const problems = problemsFor(facts, draftFrom(facts))
    expect(problems.map((p) => p.code).sort()).toEqual(['has-id', 'no-genre', 'no-package'])
    expect(problems.every((p) => p.level === 'warning')).toBe(true)
    expect(draftFrom(facts).workshopId).toBe('123456')
  })

  it('knows an earlier id that is written as a number', () => {
    for (const workshopid of [2813458732, '2813458732']) expect(publishedIdOf({ workshopid })).toBe('2813458732')
    for (const workshopid of [undefined, null, '', 'x1', -5, 1.5, ['1', '2']]) expect(publishedIdOf({ workshopid })).toBeUndefined()
    expect(draftFrom(folder({ project: { workshopid: 5 } })).workshopId).toBe('5')
  })

  it('finds the files under the names the folder has', () => {
    const facts = folder({
      project: { title: 'x', type: 'video', file: 'Clip.MP4', preview: 'Preview.jpg', tags: ['Anime'] },
      sizes: { 'clip.mp4': 5, 'preview.jpg': 2_000_000 }
    })
    const draft = draftFrom(facts)
    expect(draft).toMatchObject({ file: 'clip.mp4', preview: 'preview.jpg' })
    expect(problemsFor(facts, draft).map((p) => p.code)).toEqual(['preview-large'])
    expect(draftFrom({ ...facts, files: [...facts.files, 'Clip.MP4'] }).file).toBe('Clip.MP4')
    expect(draftFrom(folder({ project: { file: 'Scene.json' }, files: [], packaged: ['scene.json'] })).file).toBe('scene.json')
  })

  it('takes an asset item as an Asset without a resolution', () => {
    const asset = (over: Partial<PublishFolderFacts> = {}): PublishFolderFacts =>
      folder({
        project: { title: 'Flare', category: 'Asset', file: 'assets.json', preview: 'preview.jpg', contentrating: 'Everyone', tags: ['Fire', 'Asset'] },
        files: ['project.json', 'assets.json', 'preview.jpg', 'contents/particles/flare.json'],
        width: undefined,
        height: undefined,
        ...over
      })
    const facts = asset()
    const draft = draftFrom(facts)

    expect(draft.type).toBe('Asset')
    expect(draft.resolution).toBe('')
    // "Asset" is the type tag, not a genre
    expect(draft.genres).toEqual(['Fire'])
    expect(tagsFor(draft)).toEqual(['Asset', 'Everyone', 'Fire'])
    expect(problemsFor(facts, draft).filter((p) => p.level === 'error')).toEqual([])
    const script = asset({
      project: { title: 'Tween', category: 'asset', file: 'script.json', preview: 'preview.gif' },
      files: ['project.json', 'script.json', 'preview.gif']
    })
    expect(problemsFor(script, draftFrom(script)).map((p) => p.code)).not.toContain('asset-no-contents')
    const bare = asset({ files: ['project.json', 'assets.json', 'preview.jpg'] })
    expect(problemsFor(bare, draftFrom(bare)).map((p) => p.code)).toContain('asset-no-contents')
    const wrong = asset({ project: { title: 'x', category: 'Asset', file: 'scene.json', preview: 'preview.jpg' }, files: ['project.json', 'scene.json', 'preview.jpg'] })
    expect(problemsFor(wrong, draftFrom(wrong)).map((p) => p.code)).toContain('asset-file')
    expect(typeTag('asset')).toBe('Asset')
  })

  it('turns the upload status into a stage and a bar position', () => {
    expect([0, 1, 2, 3, 4, 5].map(stageOfStatus)).toEqual(['preparing', 'preparing', 'preparing', 'content', 'preview', 'committing'])
    expect(percentOf({ stage: 'preparing', done: 0, total: 0 })).toBe(0)
    expect(percentOf({ stage: 'content', done: 50, total: 100 })).toBe(50)
    expect(percentOf({ stage: 'content', done: 200, total: 100 })).toBe(95)
    expect(percentOf({ stage: 'committing', done: 0, total: 0 })).toBe(99)
  })
})
