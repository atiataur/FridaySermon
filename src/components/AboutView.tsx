import { useProfiles } from '../context/ProfileContext';
import { AppIcon, HonorificText } from './ui';

export interface AboutViewProps {
  onOpenProfiles: () => void;
  mtaLiveUrl: string;
  alIslamUrl: string;
  alHakamUrl: string;
  companions313Url: string;
  waqfAppUrl: string;
}

export function AboutView({
  onOpenProfiles,
  mtaLiveUrl,
  alIslamUrl,
  alHakamUrl,
  companions313Url,
  waqfAppUrl,
}: AboutViewProps) {
  const { activeProfile, profiles } = useProfiles();
  const listenedCount = Object.keys(activeProfile.data.listenHistoryByDate).length;
  const savedCount = activeProfile.data.bookmarks.length;
  const quizCount = Object.keys(activeProfile.data.quizHistory).length;

  return (
    <div className="fs-stage">
      <div className="fs-about-grid">
        <section className="fs-about-card" aria-labelledby="fs-about-heading">
          <span className="fs-kicker">About Friday Sermon</span>
          <h1 id="fs-about-heading" className="fs-about-title">
            A calm weekly companion for adults &amp; children
          </h1>
          <p className="fs-about-copy">
            <HonorificText text="Every Friday, Hazrat Khalifatul Masih V (aba) delivers the Friday Sermon (Khutbah Jumu‘ah) from Mubarak Mosque, Islamabad, Tilford, UK. This companion brings together official audio, synced English captions, summaries, MTA broadcasts, and quizzes in one quiet place." />
          </p>
        </section>

        <section className="fs-about-card" aria-labelledby="fs-privacy-heading">
          <span className="fs-kicker fs-kicker--sage">Profiles &amp; Privacy</span>
          <h2 id="fs-privacy-heading" className="fs-about-sub-title">
            {activeProfile.name}
          </h2>
          <p className="fs-about-copy">
            {profiles.length} local profile{profiles.length === 1 ? '' : 's'} on this device ·{' '}
            {listenedCount} listened · {savedCount} saved · {quizCount} quiz{quizCount === 1 ? '' : 'zes'}.
          </p>
          <p className="fs-about-note">
            Progress and bookmarks stay privately in your browser. Export a JSON backup anytime to move profiles to another device.
          </p>
          <div className="fs-about-actions">
            <button type="button" className="btn btn-secondary" onClick={onOpenProfiles}>
              <AppIcon name="user" size={15} />
              <span>Manage Profiles &amp; Backup</span>
            </button>
          </div>
        </section>
      </div>

      <section className="fs-portals-card" aria-label="Official portals and further reading">
        <span className="fs-kicker">Official Portals &amp; Further Reading</span>
        <div className="fs-portals-grid">
          <a href="https://www.mta.tv/brand/2/friday-sermon" target="_blank" rel="noopener noreferrer" className="fs-portal-link">
            <span>MTA International</span>
            <span className="fs-portal-tag">Video ↗</span>
          </a>
          <a href={mtaLiveUrl} target="_blank" rel="noopener noreferrer" className="fs-portal-link">
            <span>MTA Live Stream</span>
            <span className="fs-portal-tag">Live ↗</span>
          </a>
          <a href={alIslamUrl} target="_blank" rel="noopener noreferrer" className="fs-portal-link">
            <span>Al Islam Sermons</span>
            <span className="fs-portal-tag">Official ↗</span>
          </a>
          <a href={alHakamUrl} target="_blank" rel="noopener noreferrer" className="fs-portal-link">
            <span>Al Hakam</span>
            <span className="fs-portal-tag">Summaries ↗</span>
          </a>
          <a href={companions313Url} target="_blank" rel="noopener noreferrer" className="fs-portal-link">
            <span>313 Companions</span>
            <span className="fs-portal-tag">Series ↗</span>
          </a>
          <a href={waqfAppUrl} target="_blank" rel="noopener noreferrer" className="fs-portal-link">
            <span>Waqf-e-Nau at Home</span>
            <span className="fs-portal-tag">Companion ↗</span>
          </a>
        </div>
        <p className="fs-synopsis-note">
          Unofficial companion reader. Audio, transcripts, captions, and video remain the property of Al Islam and MTA International.
        </p>
      </section>
    </div>
  );
}

export default AboutView;
