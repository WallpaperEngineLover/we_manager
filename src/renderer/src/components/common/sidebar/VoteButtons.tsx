import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Heart, HeartCrack, Loader2, ThumbsDown, ThumbsUp, type LucideIcon } from 'lucide-react'
import clsx from 'clsx'
import { useFavoriteAction, useFavoriteIds, useItemFavoriteStatus } from '../../../hooks/useFavorites'
import { useFailedVotes } from '../../../hooks/useCardBorders'
import { useConfig } from '../../../hooks/queries'
import { useDislikedIds, useVoteAction, useVotedIds } from '../../../hooks/useVotes'
import { t } from '../../../i18n'

interface VoteButtonProps {
  icon: LucideIcon
  busy: boolean
  disabled: boolean
  unavailable: boolean
  title?: string
  active: boolean
  activeClass: string
  onClick: () => void
  children: ReactNode
}

function VoteButton({ icon: Icon, busy, disabled, unavailable, title, active, activeClass, onClick, children }: VoteButtonProps) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={unavailable ? t('vote.unavailable') : title}
      className={clsx(
        'flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs transition-colors disabled:cursor-not-allowed',
        unavailable ? 'bg-fg/5 text-gray-600 opacity-50' : active ? activeClass : 'bg-fg/5 text-gray-300 hover:bg-fg/10'
      )}
    >
      {busy ? <Loader2 size={12} className="animate-spin" /> : <Icon size={12} />}
      {children}
    </button>
  )
}

interface Props {
  id: string
  workshopId: boolean
  unavailable: boolean
}

export default function VoteButtons({ id, workshopId, unavailable }: Props) {
  const keepVotes = useConfig()?.keepVotes ?? false
  const cachedLiked = useVotedIds().has(id)
  const isDisliked = useDislikedIds().has(id)
  const { vote, isLiking, isDisliking } = useVoteAction()
  const voteError = useFailedVotes()[id]
  const isFavorite = useFavoriteIds().has(id)
  const { setFavorite, isPending: isFavoritePending } = useFavoriteAction()
  const { failure: favoriteFailure, checking: favoriteChecking } = useItemFavoriteStatus(id)
  const favoriteAdd = favoriteFailure ? favoriteFailure.add : !isFavorite

  const { data: steamVote } = useQuery({
    queryKey: ['steam-vote', id],
    queryFn: () => window.electronAPI.steam.checkVote(id),
    enabled: workshopId,
    staleTime: 60_000,
    retry: false
  })
  const onlyLikedHere = keepVotes && cachedLiked && steamVote?.liked === false
  const isLiked = onlyLikedHere || (steamVote?.liked ?? cachedLiked)
  const showDisliked = isDisliked && !isLiked
  const onlyDislikedHere = keepVotes && showDisliked && steamVote?.disliked === false
  const voting = isLiking || isDisliking

  if (!workshopId) return null

  function handleVote(up: boolean) {
    if (unavailable || (up && isLiked && !onlyLikedHere)) return
    void vote(id, up)
  }

  const favoriteTitle = favoriteFailure
    ? t('detail.tryAgain')
    : isFavorite
      ? t('favorite.inFavorites')
      : t('favorite.addToSteam')
  const favoriteBlocked = isFavoritePending || (unavailable && favoriteAdd)

  return (
    <>
      <div className="flex gap-1.5">
        <VoteButton
          icon={ThumbsUp}
          busy={isLiking}
          disabled={(isLiked && !onlyLikedHere) || voting || unavailable}
          title={onlyLikedHere ? t('vote.onlyHere') : undefined}
          unavailable={unavailable}
          active={isLiked}
          activeClass="bg-green-600/30 text-green-300"
          onClick={() => { handleVote(true) }}
        >
          {isLiked ? t('vote.liked') : t('vote.like')}
        </VoteButton>
        <VoteButton
          icon={ThumbsDown}
          busy={isDisliking}
          disabled={(showDisliked && !onlyDislikedHere) || voting || unavailable}
          title={onlyDislikedHere ? t('vote.onlyHere') : undefined}
          unavailable={unavailable}
          active={showDisliked}
          activeClass="bg-red-600/25 text-red-300"
          onClick={() => { handleVote(false) }}
        >
          {showDisliked ? t('borders.disliked') : t('vote.dislike')}
        </VoteButton>
        <button
          onClick={() => void setFavorite(id, favoriteAdd)}
          disabled={favoriteBlocked}
          title={favoriteTitle}
          aria-pressed={isFavorite}
          className={clsx(
            'flex w-9 items-center justify-center rounded-lg py-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-50',
            favoriteFailure
              ? 'bg-red-500/20 text-red-300 hover:bg-red-500/30'
              : isFavorite
                ? 'bg-pink-500/20 text-pink-300 hover:bg-pink-500/30'
                : 'bg-fg/5 text-gray-300 hover:bg-fg/10'
          )}
        >
          {isFavoritePending ? (
            <Loader2 size={12} className="animate-spin" />
          ) : favoriteFailure ? (
            <HeartCrack size={12} />
          ) : (
            <Heart size={12} fill={isFavorite ? 'currentColor' : 'none'} />
          )}
        </button>
      </div>
      {voteError && <p className="text-xs text-red-300">{voteError}.</p>}
      {favoriteFailure && (
        <p className="flex items-start gap-1.5 text-xs text-red-300">
          <HeartCrack size={12} className="mt-0.5 shrink-0" />
          <span>
            {favoriteFailure.message}.{' '}
            <button
              onClick={() => void setFavorite(id, favoriteFailure.add)}
              disabled={favoriteBlocked}
              className="underline underline-offset-2 hover:text-red-200 disabled:opacity-50"
            >
              {t('detail.tryAgain')}
            </button>
          </span>
        </p>
      )}
      {favoriteChecking && !favoriteFailure && (
        <p className="flex items-center gap-1.5 text-xs text-gray-500">
          <Loader2 size={11} className="animate-spin" />
          {t('detail.favoriteChecking')}
        </p>
      )}
    </>
  )
}
