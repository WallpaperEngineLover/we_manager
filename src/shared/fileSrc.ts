// a # or ? would end the path, a % would be decoded
export function fileSrc(path: string): string {
  return `wallpaper://${path.split('/').map(encodeURIComponent).join('/')}`
}
