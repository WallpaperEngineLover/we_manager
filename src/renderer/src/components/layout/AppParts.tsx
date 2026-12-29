import { Component, type ReactNode } from 'react'
import Sidebar from './Sidebar'
import StatusBar from './StatusBar'
import GnomeExtensionNotice from './GnomeExtensionNotice'
import GraphicsNotice from './GraphicsNotice'
import SteamCheckNotice from './SteamCheckNotice'
import BackupNotice from './BackupNotice'
import LostVotesNotice from './LostVotesNotice'
import FolderPlaylistsNotice from './FolderPlaylistsNotice'
import ConfigImportReport from '../playlist/ConfigImportReport'
import WorkshopLockNotice from './WorkshopLockNotice'
import UpdateNotice from '../updates/UpdateNotice'
import UpdatePrompt from '../updates/UpdatePrompt'
import PlaybackHotkeys from '../common/PlaybackHotkeys'
import QuickOptimizeNotice from '../common/QuickOptimizeNotice'
import BackgroundOptimizeNotice from '../common/BackgroundOptimizeNotice'
import PlayScreenPrompt from '../common/PlayScreenPrompt'
import SpanScreensPrompt from '../common/SpanScreensPrompt'
import { OptimizeVideoHost } from '../common/OptimizeVideoModal'
import { PublishHost } from '../workshop/PublishModal'
import { NewWallpaperHost } from '../create/NewWallpaperHost'
import { OwnTagsHost } from '../library/OwnTagsModal'
import { DeleteUploadsHost } from '../workshop/DeleteUploadsModal'
import { ChooseUploadHost } from '../workshop/ChooseUploadModal'
import type { AssetRequest } from '../workshop/useWorkshopFilters'
import WorkshopBrowser from '../workshop/WorkshopBrowser'
import LibraryView from '../library/LibraryView'
import PlaylistsView from '../playlist/PlaylistsView'
import SettingsView from '../settings/SettingsView'
import { t } from '../../i18n'

export type View = 'workshop' | 'library' | 'playlists' | 'settings'

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="flex h-full items-center justify-center p-8 text-center">
          <div>
            <p className="text-red-400 font-medium">{t('app.error')}</p>
            <p className="mt-2 text-xs text-gray-500">{(this.state.error as Error).message}</p>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export function Notices() {
  return (
    <>
      <GnomeExtensionNotice />
      <GraphicsNotice />
      <SteamCheckNotice />
      <WorkshopLockNotice />
      <BackupNotice />
      <LostVotesNotice />
      <FolderPlaylistsNotice />
      <UpdateNotice />
      <QuickOptimizeNotice />
      <BackgroundOptimizeNotice />
    </>
  )
}

export function Overlays() {
  return (
    <>
      <UpdatePrompt />
      <PlayScreenPrompt />
      <SpanScreensPrompt />
      <OptimizeVideoHost />
      <NewWallpaperHost />
      <OwnTagsHost />
      <PublishHost />
      <DeleteUploadsHost />
      <ChooseUploadHost />
      <ConfigImportReport />
      <PlaybackHotkeys />
    </>
  )
}

export interface ActiveViewProps {
  view: View
  assetRequest: AssetRequest
  creatorFilter: string | null
  onClearCreatorFilter: () => void
  onBrowseCreator: (steamId: string) => void
}

function ActiveView({ view, assetRequest, creatorFilter, onClearCreatorFilter, onBrowseCreator }: ActiveViewProps) {
  switch (view) {
    case 'workshop':
      return (
        <WorkshopBrowser
          assetRequest={assetRequest}
          creatorFilter={creatorFilter}
          onClearCreatorFilter={onClearCreatorFilter}
          onBrowseCreator={onBrowseCreator}
        />
      )
    case 'library':
      return <LibraryView onBrowseCreator={onBrowseCreator} />
    case 'playlists':
      return <PlaylistsView onBrowseCreator={onBrowseCreator} />
    case 'settings':
      return <SettingsView />
  }
}

export function AppLayout({ language, onNavigate, ...viewProps }: ActiveViewProps & { language: string; onNavigate: (view: View) => void }) {
  return (
    <div key={language} className="flex h-full flex-col bg-app text-gray-100">
      <Notices />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar activeView={viewProps.view} onNavigate={onNavigate} />
        <main className="flex-1 overflow-hidden">
          <div key={viewProps.view} className="view-enter h-full">
            <ActiveView {...viewProps} />
          </div>
        </main>
      </div>
      <StatusBar />
      <Overlays />
    </div>
  )
}
