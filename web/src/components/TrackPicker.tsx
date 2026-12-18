import { useEffect, useState, type FormEvent } from 'react';
import { Check, Link2, Music2, Play, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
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

function looksLikeSpotifyTrackLink(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.startsWith('https://open.spotify.com/track/') ||
    trimmed.startsWith('http://open.spotify.com/track/') ||
    trimmed.startsWith('spotify:track:')
  );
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

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSearchNotice('');
      return;
    }

    const timer = window.setTimeout(async () => {
      setSearching(true);
      setError('');
      setSearchNotice('');
      try {
        if (looksLikeSpotifyTrackLink(trimmed)) {
          const resolved = await api.resolveSpotifyTrack(trimmed);
          setResults([await enrichResolvedTrack(resolved.track)]);
          return;
        }

        if (trimmed.length < 2) {
          setResults([]);
          return;
        }

        const res = await api.searchSpotify(trimmed);
        if (res.configured) {
          setResults(res.tracks);
        } else if (spotifySession) {
          // Host fallback using browser PKCE token if Worker secret isn't set yet
          const hostTracks = await searchSpotifyWithUserToken(trimmed);
          setResults(hostTracks);
          if (hostTracks.length === 0) {
            setSearchNotice(
              'No tracks returned — or paste a direct Spotify song link (open.spotify.com/track/...).'
            );
          }
        } else {
          setResults([]);
          setSearchNotice(
            'Song name search requires the Worker Spotify secret. Paste any Spotify track link (open.spotify.com/track/...) to add a song right away.'
          );
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Search failed.');
      } finally {
        setSearching(false);
      }
    }, 340);

    return () => window.clearTimeout(timer);
  }, [query, spotifySession]);

  const handleResolveButton = async () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setSearching(true);
    setError('');
    try {
      const res = await api.resolveSpotifyTrack(trimmed);
      setSelected(await enrichResolvedTrack(res.track));
      setResults([]);
      setQuery('');
      setShowPreview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resolve Spotify track link.');
    } finally {
      setSearching(false);
    }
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

  return (
    <form onSubmit={handleSave} className="neu-card stack-md">
      <div className="row-between">
        <div className="row-gap">
          <Music2 size={18} />
          <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
            {slotIndex > 0 ? `Your Track #${slotIndex + 1}` : 'Your Track Submission'}
          </h3>
        </div>

        {existing && (
          <span className="phase-pill phase-RESULTS">
            <Check size={13} />
            Submitted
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
        <div style={{ fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
          Searching Spotify catalog...
        </div>
      )}

      {searchNotice && <div className="info-banner">{searchNotice}</div>}

      {results.length > 0 && (
        <div className="glass-panel stack-sm track-results-list">
          {results.map((track) => (
            <button
              key={track.id}
              type="button"
              onClick={() => {
                setSelected(track);
                setError('');
                setResults([]);
                setQuery('');
                setShowPreview(false);
              }}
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
