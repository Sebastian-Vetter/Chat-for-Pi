import { Folder, Monitor, Radio } from 'lucide-react';
import type { OutgoingAccessRequest } from './SharedAccess';
import './network.css';

export interface NetworkPeer {
  id: string;
  name: string;
  address: string;
  canRequest?: boolean;
  sessions: { id: string; title: string }[];
}
export interface LocalProject {
  id: string;
  title: string;
  enabled: boolean;
}
export default function NetworkTopology({
  name,
  address,
  enabled,
  peers,
  projects,
  requests,
  working,
  request,
  open,
}: {
  name: string;
  address: string;
  enabled: boolean;
  peers: NetworkPeer[];
  projects: LocalProject[];
  requests: OutgoingAccessRequest[];
  working: boolean;
  request: (owner: string, session: string) => void;
  open: (id: string) => void;
}) {
  return (
    <section className="network-topology" aria-label="Network topology">
      <div className="network-self">
        <span className="network-node-icon">
          <Monitor size={19} aria-hidden="true" />
        </span>
        <div className="network-node-copy">
          <small>THIS DEVICE</small>
          <strong>{name || 'Your installation'}</strong>
          <span>{enabled ? address : 'Not announcing on the LAN'}</span>
        </div>
        <span className={`network-state ${enabled ? 'is-online' : ''}`}>
          {enabled ? 'Online' : 'Offline'}
        </span>
      </div>
      <div className="network-branches">
        <section className="network-branch" aria-label="Your shared projects">
          <h3>
            <Folder size={14} aria-hidden="true" /> Your projects <span>{projects.length}</span>
          </h3>
          {projects.length ? (
            <ul className="network-local-projects">
              {projects.map((project) => (
                <li key={project.id}>
                  <span>{project.title}</span>
                  <small>
                    {project.enabled
                      ? enabled
                        ? 'Shared on LAN'
                        : 'Network paused'
                      : 'Sharing off'}
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="network-empty">Create a project in the Shared tab to host one here.</p>
          )}
        </section>
        <section className="network-branch" aria-label="Discovered devices">
          <h3>
            <Radio size={14} aria-hidden="true" /> Nearby devices <span>{peers.length}</span>
          </h3>
          {!enabled && (
            <p className="network-empty">
              Enable LAN sharing to discover other installations. Discovery is paused while it is
              off.
            </p>
          )}
          {enabled && !peers.length && (
            <p className="network-empty">
              No devices discovered yet. Enable LAN sharing on the other device too. Your Wi-Fi,
              firewall or VPN may block discovery.
            </p>
          )}
          {!!peers.length && (
            <ul className="network-hosts">
              {peers.map((peer) => (
                <li key={peer.id} className="network-host">
                  <div className="network-host-heading">
                    <Monitor size={15} aria-hidden="true" />
                    <div className="network-node-copy">
                      <strong>{peer.name}</strong>
                      <span>{peer.address} · unverified discovery</span>
                    </div>
                    <span className="network-count">
                      {peer.sessions.length} {peer.sessions.length === 1 ? 'project' : 'projects'}
                    </span>
                  </div>
                  {!peer.sessions.length ? (
                    <p className="network-empty">
                      Device found, but no projects are shared. Ask the host to turn project sharing
                      on.
                    </p>
                  ) : (
                    <ul
                      className="network-projects"
                      aria-label={`Shared projects from ${peer.name}`}
                    >
                      {peer.sessions.map((session) => {
                        const access = requests.find(
                          (item) => item.ownerId === peer.id && item.sessionId === session.id,
                        );
                        const approved = access?.state === 'approved' && !!access.remoteId;
                        const pending = access?.state === 'pending';
                        return (
                          <li key={session.id} className="network-project">
                            <Folder size={14} aria-hidden="true" />
                            <div className="network-node-copy">
                              <strong>{session.title}</strong>
                              <span>
                                {!peer.canRequest
                                  ? 'Host update needed for access requests'
                                  : approved
                                    ? 'Access approved'
                                    : pending
                                      ? 'Waiting for host approval'
                                      : access?.state === 'denied'
                                        ? 'Request declined by host'
                                        : 'Host approval required'}
                              </span>
                            </div>
                            <button
                              className="secondary-button"
                              disabled={
                                working || pending || (!approved && (!enabled || !peer.canRequest))
                              }
                              onClick={() =>
                                approved ? open(access.remoteId!) : request(peer.id, session.id)
                              }
                            >
                              {approved
                                ? 'Open project'
                                : !peer.canRequest
                                  ? 'Update needed'
                                  : pending
                                    ? 'Request sent'
                                    : 'Request access'}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <p className="network-trust-note">
        Only announcing Pi installations appear here, not every device on your network. Discovery
        does not verify identities. Confirm the host before requesting access; the host decides
        Reader or Writer.
      </p>
    </section>
  );
}
