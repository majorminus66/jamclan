import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Check, Link2, Music2, Play, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../lib/api';
import { formatDuration } from '../lib/format';
import { getSpotifyTrackWithUserToken, searchSpotifyWithUserToken } from '../lib/spotifyPkce';
import type { RoundStatus, SpotifyTrackSummary, SubmissionItem } from '../lib/types';
import { AlbumArt } from './AlbumArt';
import { SpotifyEmbed } from './SpotifyEmbed';

interface TrackPickerProps {
  roundId: string;
  slotIndex: number;
  existing: SubmissionItem | undefined;
  onSaved: (autoAdvancedTo?: RoundStatus | null) => Promise<void>;
}

type QueryKind = 'empty' | 'spotify-track' | 'spotify-other' | 'url-other' | 'text';

const SPOTIFY_TRACK_URL = /^(?:https?:\/\/)?open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?track\/[A-Za-z0-9]{10,40}(?:[/?#].*)?$/i;
const SPOTIFY_TRACK_URI = /^spotify:track:[A-Za-z0-9]{10,40}$/i;

/** Decide whether the search box holds a Spotify track link, another link, or search text. */
function classifyQuery(value: string): QueryKind {
  const trimmed = value.trim();
  if (!trimmed) return 'empty';
  if (SPOTIFY_TRACK_URL.test(trimmed) || SPOTIFY_TRACK_URI.test(trimmed)) return 'spotify-track';
  if (/^spotify:/i.test(trimmed) || /^(?:https?:\/\/)?(?:[\w-]+\.)*spotify\.(?:com|link)\b/i.test(trimmed)) {
    return 'spotify-other';
  }
  if (/^https?:\/\//i.test(trimmed) || /^www\./i.test(trimmed)) return 'url-other';
  return 'text';
}

function looksLikeSpotifyTrackLink(value: string): boolean {
  return classifyQuery(value) === 'spotify-track';
}

function spotifyOtherLinkMessage(value: string): string {
  const kind = /(album|playlist|artist|episode|show|user)/i.exec(value)?.[1]?.toLowerCase();
  return kind
    ? `That's a Spotify ${kind} link. Paste a single track link instead (open.spotify.com/track/…).`
    : 'That Spotify link isn\u2019t a track. Paste a track link (open.spotify.com/track/…) or a spotify:track: URI.';
}

function isMetadataIncomplete(track: SpotifyTrackSummary): boolean {
  const artists = track.artists?.trim() ?? '';
  return (
    !artists ||
    artists === 'Spotify Track' ||
    artists === 'Unknown Artist' ||
    !track.album?.trim() ||
    !(track.durationMs > 0)
  );
}

export function TrackPicker({ roundId, slotIndex, existing, onSaved }: TrackPickerProps) {
  const { spotifySession } = useAuth();
  const { showToast } = useToast();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SpotifyTrackSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchNotice, setSearchNotice] = useState('');
  const [selected, setSelected] = useState<SpotifyTrackSummary | null>(() =>
    existing
      ? {
          id: existing.spotifyTrackId,
          name: existing.trackName,
          artists: existing.artistNames,
          album: existing.albumName,
          albumArtUrl: existing.albumArtUrl,
          durationMs: existing.durationMs,
          spotifyUrl: existing.spotifyUrl,
        }
      : null
  );
  const [note, setNote] = useState(existing?.note ?? '');
  const [showPreview, setShowPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  /** Inline feedback under the search box: failed link lookups, bad input, search errors. */
  const [searchError, setSearchError] = useState('');
  // Only the newest lookup may update results (typing fast, Enter during a debounce, …).
  const lookupSeq = useRef(0);

  // A pasted link resolved without full metadata (no Worker Spotify secret): fill in
  // artist / album / duration from the connected user's Spotify account when available.
  const enrichResolvedTrack = async (track: SpotifyTrackSummary): Promise<SpotifyTrackSummary> => {
    if (!spotifySession || !isMetadataIncomplete(track)) return track;
    try {
      const full = await getSpotifyTrackWithUserToken(track.id);
      if (!full) return track;
      return {
        ...track,
        name: track.name || full.name,
        artists:
          track.artists && track.artists !== 'Spotify Track' && track.artists !== 'Unknown Artist'
            ? track.artists
            : full.artists,
        album: track.album || full.album,
        albumArtUrl: track.albumArtUrl || full.albumArtUrl,
        durationMs: track.durationMs > 0 ? track.durationMs : full.durationMs,
      };
    } catch {
      return track;
    }
  };

  const existingKey = existing ? `${existing.id}:${existing.updatedAt}` : '';
  useEffect(() => {
    if (existing) {
      setSelected({
        id: existing.spotifyTrackId,
        name: existing.trackName,
        artists: existing.artistNames,
        album: existing.albumName,
        albumArtUrl: existing.albumArtUrl,
        durationMs: existing.durationMs,
        spotifyUrl: existing.spotifyUrl,
      });
      setNote(existing.note);
    } else {
      setSelected(null);
      setNote('');
    }
    // Only re-seed when the saved submission actually changes (not on every refetch),
    // so a background refresh doesn't discard an in-progress edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingKey]);

  const stageTrack = (track: SpotifyTrackSummary, preview: boolean) => {
    setSelected(track);
    setError('');
    setSearchError('');
    setSearchNotice('');
    setResults([]);
    setQuery('');
    setShowPreview(preview);
  };

  /**
   * Run a lookup for the current box contents. Spotify track links/URIs resolve to the
   * track directly (no text-search dropdown); other input is validated or searched.
   */
  const runLookup = async (raw: string) => {
    const trimmed = raw.trim();
    const kind = classifyQuery(trimmed);
    const seq = ++lookupSeq.current;
    const isCurrent = () => seq === lookupSeq.current;

    setResults([]);
    setSearchNotice('');
    setSearchError('');

    if (kind === 'empty') {
      setSearching(false);
      return;
    }
    if (kind === 'spotify-other') {
      setSearching(false);
      setSearchError(spotifyOtherLinkMessage(trimmed));
      return;
    }
    if (kind === 'url-other') {
      setSearching(false);
      setSearchError(
        'Only Spotify track links are supported. Paste an open.spotify.com/track/… link or search by song name.'
      );
      return;
    }
    if (kind === 'text' && trimmed.length < 2) {
      setSearching(false);
      setSearchNotice('Keep typing — enter at least 2 characters to search.');
      return;
    }

    setSearching(true);
    try {
      if (kind === 'spotify-track') {
        try {
          const resolved = await api.resolveSpotifyTrack(trimmed);
          const track = await enrichResolvedTrack(resolved.track);
          if (!isCurrent()) return;
          stageTrack(track, true);
        } catch (err) {
          if (!isCurrent()) return;
          const reason = err instanceof Error ? err.message : '';
          setSearchError(
            `Couldn't load that Spotify link${reason ? `: ${reason}` : '.'} Check the link, or search by song name instead.`
          );
        }
        return;
      }

      let res: Awaited<ReturnType<typeof api.searchSpotify>>;
      try {
        res = await api.searchSpotify(trimmed);
      } catch (err) {
        if (!isCurrent()) return;
        const status = err instanceof ApiError ? err.status : 0;
        const reason = err instanceof Error ? err.message : '';
        setSearchError(
          status === 401 || status === 403
            ? 'Spotify search isn\u2019t authorized right now. Paste a Spotify track link (open.spotify.com/track/…) instead.'
            : `Spotify search failed${reason && status ? ` (${reason})` : ' — check your connection'}. Try again, or paste a Spotify track link instead.`
        );
        return;
      }
      if (!isCurrent()) return;

      if (res.configured) {
        setResults(res.tracks);
        if (res.tracks.length === 0) {
          setSearchNotice(`No Spotify tracks match “${trimmed}”. Try different words or paste a track link.`);
        }
        return;
      }

      if (spotifySession) {
        // Fallback: search with the connected user's own Spotify token.
        try {
          const hostTracks = await searchSpotifyWithUserToken(trimmed, { throwOnError: true });
          if (!isCurrent()) return;
          setResults(hostTracks);
          if (hostTracks.length === 0) {
            setSearchNotice(`No Spotify tracks match “${trimmed}”. Try different words or paste a track link.`);
          }
        } catch (err) {
          if (!isCurrent()) return;
          setSearchError(
            err instanceof Error && /401|403|expired|reconnect/i.test(err.message)
              ? 'Your Spotify connection has expired. Reconnect Spotify, or paste a Spotify track link instead.'
              : 'Spotify search failed — check your connection. Try again, or paste a Spotify track link instead.'
          );
        }
        return;
      }

      setSearchNotice(
        'Song-name search isn\u2019t available right now. Paste any Spotify track link (open.spotify.com/track/…) to add a song.'
      );
    } finally {
      if (isCurrent()) setSearching(false);
    }
  };

  // Debounced lookup while typing.
  useEffect(() => {
    if (!query.trim()) {
      lookupSeq.current += 1; // cancel anything in flight
      setResults([]);
      setSearchNotice('');
      setSearchError('');
      setSearching(false);
      return;
    }
    const timer = window.setTimeout(() => {
      void runLookup(query);
    }, 340);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, spotifySession]);

  const handleSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    // Enter in the search box searches / loads the link; it never submits the pick.
    e.preventDefault();
    if (e.nativeEvent.isComposing) return;
    if (!searching || looksLikeSpotifyTrackLink(query)) {
      void runLookup(query);
    }
  };

  const handleResolveButton = () => {
    void runLookup(query);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected) {
      setError('Search for a song or paste a Spotify track link first.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await api.upsertSubmission(roundId, {
        slotIndex,
        spotifyTrackId: selected.id,
        trackName: selected.name,
        artistNames: selected.artists,
        albumName: selected.album,
        albumArtUrl: selected.albumArtUrl,
        durationMs: selected.durationMs,
        spotifyUrl: selected.spotifyUrl,
        note,
        hideNoteUntilResults: true,
      });
      if (!res.autoAdvancedTo) {
        showToast('Submission locked in!', 'success');
      }
      await onSaved(res.autoAdvancedTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save submission.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    setSaving(true);
    setError('');
    try {
      await api.deleteSubmission(roundId, slotIndex);
      setSelected(null);
      setNote('');
      showToast('Submission removed', 'info');
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove submission.');
    } finally {
      setSaving(false);
    }
  };

  // A different track is staged but not saved yet: the old pick is no longer "Submitted".
  const replacementStaged = Boolean(
    existing && (!selected || selected.id !== existing.spotifyTrackId)
  );

  return (
    <form onSubmit={handleSave} className="neu-card stack-md">
      <div className="row-between">
        <div className="row-gap">
          <Music2 size={18} />
          <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
            {slotIndex > 0 ? `Your Track #${slotIndex + 1}` : 'Your Track Submission'}
          </h3>
        </div>

        {existing && !replacementStaged && (
          <span className="phase-pill phase-RESULTS">
            <Check size={13} />
            Submitted
          </span>
        )}
        {replacementStaged && (
          <span className="phase-pill phase-VOTING" title="Click Update Pick to save this track">
            Unsaved change
          </span>
        )}
      </div>

      <div className="field-group">
        <label htmlFor={`track-search-${slotIndex}`} className="field-label">
          Search Spotify by song/artist or paste a Spotify track link
        </label>
        <div className="row-gap">
          <div style={{ position: 'relative', flex: 1, minWidth: 'min(220px, 100%)' }}>
            <Search
              size={16}
              style={{
                position: 'absolute',
                left: 14,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--ink-muted)',
                pointerEvents: 'none',
              }}
            />
            <input
              id={`track-search-${slotIndex}`}
              className="neu-input"
              style={{ paddingLeft: 40 }}
              type="text"
              placeholder="Search e.g. Kavinsky Nightcall or paste open.spotify.com/track/..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              enterKeyHint="search"
              autoComplete="off"
              aria-invalid={Boolean(searchError)}
              aria-describedby={searchError ? `track-search-error-${slotIndex}` : undefined}
            />
          </div>
          {looksLikeSpotifyTrackLink(query) && (
            <button
              type="button"
              className="btn btn-neu btn-sm"
              onClick={handleResolveButton}
              disabled={searching}
            >
              <Link2 size={15} />
              Load Link
            </button>
          )}
        </div>
      </div>

      {searching && (
        <div style={{ fontSize: '0.86rem', color: 'var(--ink-secondary)' }} role="status">
          {looksLikeSpotifyTrackLink(query) ? 'Loading Spotify link...' : 'Searching Spotify catalog...'}
        </div>
      )}

      {searchError && (
        <div id={`track-search-error-${slotIndex}`} className="error-banner" role="alert">
          {searchError}
        </div>
      )}

      {searchNotice && !searchError && <div className="info-banner">{searchNotice}</div>}

      {results.length > 0 && !looksLikeSpotifyTrackLink(query) && (
        <div className="glass-panel stack-sm track-results-list">
          {results.map((track) => (
            <button
              key={track.id}
              type="button"
              onClick={() => stageTrack(track, false)}
              className="track-row"
            >
              <AlbumArt url={track.albumArtUrl} trackName={track.name} />
              <div className="track-meta">
                <p className="track-title">{track.name}</p>
                <p className="track-artist">
                  {track.artists}
                  {track.album ? ` · ${track.album}` : ''}
                </p>
              </div>
              {track.durationMs > 0 && (
                <span className="track-duration tabular-nums">
                  {formatDuration(track.durationMs)}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div className="neu-inset stack-sm" style={{ padding: 14 }}>
          <div className="row-between">
            <div className="row-gap" style={{ minWidth: 0, flex: 1 }}>
              <AlbumArt url={selected.albumArtUrl} trackName={selected.name} />
              <div className="track-meta">
                <p className="track-title">{selected.name}</p>
                <p className="track-artist">
                  {selected.artists}
                  {selected.album ? ` · ${selected.album}` : ''}
                </p>
              </div>
            </div>

            <button
              type="button"
              className="btn btn-neu btn-sm"
              onClick={() => setShowPreview((v) => !v)}
            >
              <Play size={13} />
              {showPreview ? 'Hide Player' : 'Preview'}
            </button>
          </div>

          {showPreview && <SpotifyEmbed kind="track" spotifyId={selected.id} title={selected.name} />}
        </div>
      )}

      <div className="field-group">
        <label htmlFor={`track-note-${slotIndex}`} className="field-label">
          Comment (optional)
        </label>
        <input
          id={`track-note-${slotIndex}`}
          className="neu-input"
          type="text"
          maxLength={280}
          placeholder="Leave a comment"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
          Comments stay hidden until all ballots are in and final results are revealed.
        </span>
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="row-between">
        {existing ? (
          <button
            type="button"
            className="btn btn-danger-ghost btn-sm"
            onClick={handleRemove}
            disabled={saving}
          >
            <Trash2 size={14} />
            Withdraw Pick
          </button>
        ) : (
          <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
            Hidden from everyone until voting starts
          </span>
        )}

        <button
          type="submit"
          id={`save-submission-btn-${slotIndex}`}
          className={`btn ${selected ? 'btn-purple' : 'btn-inactive'}`}
          disabled={saving || !selected}
        >
          {saving ? 'Saving...' : existing ? 'Update Pick' : 'Submit Pick'}
        </button>
      </div>
    </form>
  );
}
