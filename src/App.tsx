import { useEffect } from 'react';
import { useResearchStore } from './store/useResearchStore';
import { connectWorkspaceStream } from './api/backendClient';
import { MobilePhoneRoute } from './components/MobilePhoneRoute';
import { TopBar } from './components/TopBar';
import { LeftRail } from './components/LeftRail';
import { CanvasView } from './components/CanvasView';
import { TopicView } from './components/TopicView';
import { ListView } from './components/ListView';
import { AgentRail } from './components/AgentRail';
import { TimelineScrubber } from './components/TimelineScrubber';
import { CommandPalette } from './components/CommandPalette';
import { AddSourceModal } from './components/AddSourceModal';
import { EvolutionModal } from './components/EvolutionModal';
import { LedgerModal } from './components/LedgerModal';
import { PhoneApprovalModal } from './components/PhoneApprovalModal';
import { ExportModal } from './components/ExportModal';
import { HonestyModal } from './components/HonestyModal';
import { DemoDock } from './components/DemoDock';
import { ToastStack } from './components/ToastStack';

export function App() {
  const viewMode = useResearchStore((s) => s.viewMode);
  const activeWs = useResearchStore((s) => s.activeWs);
  const backendOnline = useResearchStore((s) => s.backendOnline);
  const initBackendSync = useResearchStore((s) => s.initBackendSync);
  const receiveRemoteEvent = useResearchStore((s) => s.receiveRemoteEvent);
  const reloadFromStorage = useResearchStore((s) => s.reloadFromStorage);

  const isPhoneRoute =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('phone') === '1';

  // Boot SQLite WAL sync when FastAPI backend is reachable
  useEffect(() => {
    void initBackendSync();
  }, [initBackendSync]);

  // Subscribe to real-time WebSocket event bus for current workspace
  useEffect(() => {
    if (!backendOnline) return;
    return connectWorkspaceStream(activeWs, receiveRemoteEvent);
  }, [backendOnline, activeWs, receiveRemoteEvent]);

  // Cross-tab browser storage sync for standalone/Vercel mode (e.g., /?phone=1 tab)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'researchgraph_ledger_events_v1' || e.key === 'researchgraph_workspaces_v1') {
        reloadFromStorage();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [reloadFromStorage]);

  // Responsive rail collapse on smaller viewports at first load
  useEffect(() => {
    if (window.innerWidth < 1024) {
      useResearchStore.getState().setLeftRailOpen(false);
    }
    if (window.innerWidth < 840) {
      useResearchStore.getState().setRightRailOpen(false);
    }
  }, []);

  // Global keyboard shortcuts (Linear / Obsidian ergonomics)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const st = useResearchStore.getState();

      // Cmd/Ctrl+K -> Hybrid Search & Command Palette
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        st.setActiveModal(st.activeModal === 'command' ? null : 'command');
        return;
      }

      // Cmd/Ctrl+Z -> Compensating Ledger Undo
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !inInput) {
        e.preventDefault();
        st.undoLast();
        return;
      }

      if (e.key === 'Escape') {
        if (st.activeModal) st.setActiveModal(null);
        else if (st.showMessyTabs) st.setShowMessyTabs(false);
        else if (st.connectFromNodeId) st.setConnectFromNodeId(null);
        else if (st.selectedEdgeId) st.selectEdge(null);
        return;
      }

      if (inInput || st.activeModal) return;

      if (e.key === '1') st.setViewMode('graph');
      else if (e.key === '2') st.setViewMode('topic');
      else if (e.key === '3') st.setViewMode('list');
      else if (e.key.toLowerCase() === 'f') st.triggerFitView();
      else if (e.key === ' ') {
        e.preventDefault();
        if (st.isPlayingReplay) {
          st.setPlayingReplay(false);
        } else {
          if (st.replaySeq === null || st.replaySeq >= st.projected.maxSeq) {
            st.setReplaySeq(1);
          }
          st.setPlayingReplay(true);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (isPhoneRoute) {
    return (
      <>
        <MobilePhoneRoute />
        <ToastStack />
      </>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#F6F5F1] text-[#18181B]">
      {/* Top 52px Command Bar */}
      <TopBar />

      {/* Main 3-column Workspace Body */}
      <main className="flex-1 flex min-h-0 overflow-hidden relative">
        <LeftRail />

        <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden relative">
          {viewMode === 'graph' && <CanvasView />}
          {viewMode === 'topic' && <TopicView />}
          {viewMode === 'list' && <ListView />}
        </div>

        <AgentRail />
      </main>

      {/* Bottom 66px Git-Style Time-Travel Scrubber */}
      <TimelineScrubber />

      {/* Contextual Modals & Drawers */}
      <CommandPalette />
      <AddSourceModal />
      <EvolutionModal />
      <LedgerModal />
      <PhoneApprovalModal />
      <ExportModal />
      <HonestyModal />

      {/* Floating 5-Minute Guided Hackathon Demo Dock */}
      <DemoDock />

      {/* Non-blocking Toast Feedback */}
      <ToastStack />
    </div>
  );
}

export default App;
