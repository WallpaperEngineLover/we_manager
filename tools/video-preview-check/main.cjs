const { app, BrowserWindow, protocol, net } = require('electron')
const { pathToFileURL } = require('url')
const path = require('path')
const { rangeResponse } = require(process.env.VT_RANGE_MODULE)
const ROOT = process.env.VT_ROOT
protocol.registerSchemesAsPrivileged([{ scheme: 'wallpaper', privileges: { supportFetchAPI: true, corsEnabled: true, stream: true } }])
app.whenReady().then(async () => {
  protocol.handle('wallpaper', async (request) => {
    const filePath = decodeURIComponent(request.url.replace('wallpaper://', ''))
    if (!path.resolve(filePath).startsWith(ROOT)) return new Response(null, { status: 403 })
    try {
      const range = request.headers.get('range')
      const partial = range ? await rangeResponse(filePath, range, { 'Access-Control-Allow-Origin': '*' }) : null
      if (partial) return partial
      const res = await net.fetch(pathToFileURL(filePath).toString())
      const headers = new Headers(res.headers)
      headers.set('Access-Control-Allow-Origin', '*')
      return new Response(res.body, { status: res.status, headers })
    } catch { return new Response(null, { status: 404 }) }
  })
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  win.webContents.on('console-message', (_e, _l, msg) => console.log('PAGE', msg))
  await win.loadFile(path.join(__dirname, 'page.html'))
  await win.webContents.executeJavaScript(`play(${JSON.stringify(process.env.VT_URL)})`)
  setTimeout(() => app.quit(), 15000)
})
