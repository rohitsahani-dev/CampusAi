import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  HardDrive,
  UploadCloud,
  Search,
  Eye,
  RefreshCw,
  Trash2,
  FileText,
  Sparkles,
  Plus,
  FolderOpen,
  Pencil,
} from 'lucide-react';
import { Button, Card, EmptyState, KpiCard, Modal, StatusText } from '../components/ui/Primitives';
import { EditorialImage, PageHeroBanner } from '../components/ui/EditorialImage';
import { apiRequest } from '../services/api';
import type { DocumentChunk, Institution, KnowledgeSource } from '../types';
import { formatBytes, formatRelativeTime } from '../utils/format';

export function KnowledgeBasePage({
  institution,
  initialInspectDocId,
}: {
  institution: Institution;
  initialInspectDocId?: string | null;
}) {
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [stats, setStats] = useState({
    total: 0,
    indexed: 0,
    processing: 0,
    failed: 0,
    storageUsedBytes: 0,
    storageLimitBytes: 10737418240,
  });

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [sortBy, setSortBy] = useState('newest');
  const [selectedId, setSelectedId] = useState<string | null>(initialInspectDocId || null);
  const [loading, setLoading] = useState(true);

  const [uploadCategory, setUploadCategory] = useState('Admissions');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadSuccess, setUploadSuccess] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Grounding Test inside right inspector
  const [groundingQuery, setGroundingQuery] = useState('What documents are required for admission?');
  const [groundingMatches, setGroundingMatches] = useState<
    Array<{ chunkId: string; pageNumber: number; content: string; score: number }>
  >([]);
  const [testingGrounding, setTestingGrounding] = useState(false);

  // Full Knowledge Source Inspector Modal
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<'chunks' | 'raw'>('chunks');
  const [inspectorData, setInspectorData] = useState<{
    source: KnowledgeSource;
    chunks: DocumentChunk[];
    citationsCount: number;
  } | null>(null);

  // Category manager modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  // Edit & delete confirmation state
  const [editDocOpen, setEditDocOpen] = useState(false);
  const [editDocTitle, setEditDocTitle] = useState('');
  const [editDocCategory, setEditDocCategory] = useState('Admissions');
  const [editDocId, setEditDocId] = useState<string | null>(null);
  const [savingDoc, setSavingDoc] = useState(false);
  const [reindexingId, setReindexingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<KnowledgeSource | null>(null);
  const [deletingDoc, setDeletingDoc] = useState(false);

  const loadKnowledge = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        category: catFilter,
        status: statusFilter,
        search,
        sort: sortBy,
      });
      const res = await apiRequest<{
        sources: KnowledgeSource[];
        categories: string[];
        stats: typeof stats;
      }>(`/knowledge?${qs.toString()}`);
      setSources(res.sources);
      setCategories(res.categories);
      setStats(res.stats);
      if (res.sources.length > 0 && (!selectedId || !res.sources.some((s) => s.id === selectedId))) {
        setSelectedId(res.sources[0].id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadKnowledge();
  }, [institution.id, catFilter, statusFilter, search, sortBy]);

  useEffect(() => {
    if (initialInspectDocId) {
      setSelectedId(initialInspectDocId);
      openInspectorModal(initialInspectDocId);
    }
  }, [initialInspectDocId]);

  const selectedSource = sources.find((s) => s.id === selectedId) || null;

  useEffect(() => {
    if (selectedSource) {
      runGroundingTest(selectedSource.id, groundingQuery);
    } else {
      setGroundingMatches([]);
    }
  }, [selectedSource?.id]);

  const runGroundingTest = async (docId: string, query: string) => {
    if (!query.trim()) return;
    setTestingGrounding(true);
    try {
      const res = await apiRequest<{ matches: typeof groundingMatches }>(`/knowledge/${docId}/grounding-test`, {
        method: 'POST',
        body: JSON.stringify({ query }),
      });
      setGroundingMatches(res.matches);
    } catch {
      setGroundingMatches([]);
    } finally {
      setTestingGrounding(false);
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setUploadError('');
    setUploadSuccess('');
    const uploaded: KnowledgeSource[] = [];
    const errors: string[] = [];
    try {
      for (const file of Array.from(files)) {
        try {
          const formData = new FormData();
          formData.append('file', file);
          formData.append('category', uploadCategory);
          const res = await apiRequest<{ source: KnowledgeSource }>('/knowledge/upload', {
            method: 'POST',
            body: formData,
          });
          uploaded.push(res.source);
        } catch (err) {
          errors.push(`${file.name}: ${err instanceof Error ? err.message : 'Upload failed.'}`);
        }
      }
      if (uploaded.length > 0) {
        const last = uploaded[uploaded.length - 1];
        setUploadSuccess(
          uploaded.length === 1
            ? `Indexed "${last.title}" (${last.chunk_count} chunks ready for AI retrieval).`
            : `Indexed ${uploaded.length} documents into ${uploadCategory}.`
        );
        setSelectedId(last.id);
        await loadKnowledge();
      }
      if (errors.length > 0) {
        setUploadError(errors.join(' · '));
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const openInspectorModal = async (docId: string) => {
    try {
      const res = await apiRequest<{
        source: KnowledgeSource;
        chunks: DocumentChunk[];
        citationsCount: number;
      }>(`/knowledge/${docId}`);
      setInspectorData(res);
      setInspectorOpen(true);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to inspect document.');
    }
  };

  const openEditDoc = (doc: KnowledgeSource) => {
    setEditDocId(doc.id);
    setEditDocTitle(doc.title);
    setEditDocCategory(doc.category);
    setEditDocOpen(true);
  };

  const handleSaveDocEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDocId || !editDocTitle.trim()) return;
    setSavingDoc(true);
    setUploadError('');
    try {
      const res = await apiRequest<{ source: KnowledgeSource }>(`/knowledge/${editDocId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: editDocTitle.trim(), category: editDocCategory.trim() }),
      });
      setSources((prev) => prev.map((s) => (s.id === editDocId ? { ...s, ...res.source } : s)));
      if (inspectorData?.source.id === editDocId) {
        setInspectorData({ ...inspectorData, source: { ...inspectorData.source, ...res.source } });
      }
      setEditDocOpen(false);
      setUploadSuccess(`Updated "${res.source.title}".`);
      await loadKnowledge();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to update document.');
    } finally {
      setSavingDoc(false);
    }
  };

  const handleReindex = async (docId: string) => {
    setReindexingId(docId);
    setUploadError('');
    setUploadSuccess('');
    try {
      const res = await apiRequest<{ source: KnowledgeSource; totalChunks: number; embeddedChunks: number }>(
        `/knowledge/${docId}/reindex`,
        { method: 'POST' }
      );
      setUploadSuccess(
        `Re-indexed "${res.source.title}" (${res.totalChunks} chunks, ${res.embeddedChunks} vector-embedded).`
      );
      await loadKnowledge();
      if (inspectorData?.source.id === docId) {
        await openInspectorModal(docId);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to re-index document.');
    } finally {
      setReindexingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeletingDoc(true);
    setUploadError('');
    try {
      await apiRequest(`/knowledge/${deleteTarget.id}`, { method: 'DELETE' });
      if (selectedId === deleteTarget.id) setSelectedId(null);
      if (inspectorData?.source.id === deleteTarget.id) {
        setInspectorOpen(false);
        setInspectorData(null);
      }
      setUploadSuccess(`Deleted "${deleteTarget.title}".`);
      setDeleteTarget(null);
      await loadKnowledge();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to delete document.');
    } finally {
      setDeletingDoc(false);
    }
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    if (!categories.includes(newCategoryName.trim())) {
      setCategories((prev) => [...prev, newCategoryName.trim()]);
      setUploadCategory(newCategoryName.trim());
    }
    setNewCategoryName('');
    setCatModalOpen(false);
  };

  const syncPercent = stats.total > 0 ? Math.round((stats.indexed / stats.total) * 100) : 100;

  return (
    <div className="space-y-5">
      <PageHeroBanner
        imageSrc="/src/assets/images/university_library_interior_1798605518639.jpg"
        imageAlt="Modern university library reading room with walnut bookshelves and natural light"
        breadcrumb="Dashboard / Knowledge Base"
        title="Knowledge Base"
        subtitle={`Manage ${institution.name}’s verified institutional documents and power grounded AI answers.`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setCatModalOpen(true)}>
              <FolderOpen className="w-3.5 h-3.5" />
              Manage Categories
            </Button>
            <Button
              variant="lime"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
            >
              <Plus className="w-4 h-4" />
              {uploading ? 'Indexing...' : 'Upload Documents'}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.txt,.md,.csv,.json,.docx"
              className="hidden"
              onChange={(e) => handleUploadFiles(e.target.files)}
            />
          </>
        }
      />

      {/* 4 KPI Cards */}
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard label="Total Documents" value={stats.total} delta="Isolated" icon={<BookOpen className="w-4 h-4" />} />
        <KpiCard label="Indexed Documents" value={stats.indexed} delta={`${syncPercent}% synced`} icon={<CheckCircle2 className="w-4 h-4" />} />
        <KpiCard
          label="Processing Queue"
          value={stats.processing}
          delta={stats.processing === 0 ? 'Ready' : 'In queue'}
          icon={<Clock className="w-4 h-4" />}
          iconBg="bg-[#F1EEFE] text-[#6D28D9] dark:bg-[#26213B] dark:text-[#A78BFA]"
          sparkColor="#8B7CF6"
        />
        <KpiCard
          label="Storage Used"
          value={formatBytes(stats.storageUsedBytes)}
          delta={`of ${formatBytes(stats.storageLimitBytes)}`}
          icon={<HardDrive className="w-4 h-4" />}
        />
      </div>

      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          handleUploadFiles(e.dataTransfer.files);
        }}
        className={`rounded-xl border-2 border-dashed px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
          dragOver
            ? 'border-[#84CC16] bg-[#EEFBD7]/70 dark:bg-[#263315]/60'
            : 'border-[#C7E98A] dark:border-[#394D1E] bg-[#F7FCEB]/70 dark:bg-[#192211]'
        }`}
      >
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[#EEFBD7] dark:bg-[#263315] text-[#3F6212] dark:text-[#B7F357] flex items-center justify-center shrink-0">
            <UploadCloud className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-semibold">Drop your documents here or browse files</p>
            <p className="text-xs text-[#777B78] dark:text-[#9CA09C]">
              Supports PDF, DOCX, TXT, MD, CSV, JSON · Max 25 MB per file · Automatically chunked and indexed
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <select
            aria-label="Upload category"
            value={uploadCategory}
            onChange={(e) => setUploadCategory(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817]"
          >
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <Button variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
            {uploading ? 'Processing...' : 'Browse Files'}
          </Button>
        </div>
      </div>

      {uploadError && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {uploadError}
        </div>
      )}
      {uploadSuccess && (
        <div className="p-3 rounded-lg bg-[#EEFBD7] dark:bg-[#263315] border border-[#D4F09A] dark:border-[#394D1E] text-xs text-[#3F6212] dark:text-[#B7F357]">
          {uploadSuccess}
        </div>
      )}

      {/* Main Split: Document Table + Knowledge Source Inspector */}
      <div className="grid lg:grid-cols-12 gap-4 items-start">
        <Card className="lg:col-span-8 overflow-hidden">
          <div className="p-3.5 border-b border-[#E9EAE6] dark:border-[#2A2C29] flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-[#777B78] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search documents..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by category"
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817]"
              >
                <option value="All">All Categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select
                aria-label="Filter by indexing status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817]"
              >
                <option value="All">All Statuses</option>
                <option value="Indexed">Indexed</option>
                <option value="Processing">Processing</option>
                <option value="Failed">Failed</option>
              </select>
              <select
                aria-label="Sort documents"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817]"
              >
                <option value="newest">Sort: Newest Uploaded</option>
                <option value="name">Sort: Title A–Z</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-[#777B78]">Loading knowledge sources...</div>
          ) : sources.length === 0 ? (
            <div className="pt-6 px-6">
              <div className="max-w-sm mx-auto">
                <EditorialImage
                  src="/src/assets/images/university_library_interior_1798605518639.jpg"
                  alt="University library reading room"
                  className="aspect-[16/9] w-full rounded-xl border border-[#E3E6E1] dark:border-[#262A2D]"
                  caption="Illustrative scene"
                />
              </div>
              <EmptyState
                icon={<FileText className="w-5 h-5" />}
                title="No documents found"
                description="Upload your institution's admission handbook, fee schedule, or academic calendar to enable grounded AI replies."
                action={<Button size="sm" onClick={() => fileInputRef.current?.click()}>Upload Document</Button>}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E9EAE6] dark:border-[#2A2C29] text-[11px] font-semibold text-[#777B78] uppercase tracking-wider">
                    <th className="py-3 px-4">Document</th>
                    <th className="py-3 px-3">Category</th>
                    <th className="py-3 px-3">Size</th>
                    <th className="py-3 px-3">Uploaded By</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E9EAE6] dark:divide-[#2A2C29] text-xs">
                  {sources.map((doc) => {
                    const active = doc.id === selectedSource?.id;
                    return (
                      <tr
                        key={doc.id}
                        onClick={() => setSelectedId(doc.id)}
                        className={`cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#EEFBD7]/60 dark:bg-[#263315]/50'
                            : 'hover:bg-[#FAFAF8] dark:hover:bg-[#202220]'
                        }`}
                      >
                        <td className="py-3 px-4 font-semibold">
                          <div className="flex items-center gap-2">
                            <FileText className="w-4 h-4 text-[#777B78] shrink-0" />
                            <span className="truncate max-w-[200px]">{doc.title}</span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-[#777B78]">{doc.category}</td>
                        <td className="py-3 px-3 text-[#777B78] tabular-nums">{formatBytes(doc.file_size_bytes)}</td>
                        <td className="py-3 px-3 text-[#777B78]">{doc.uploaded_by}</td>
                        <td className="py-3 px-3"><StatusText status={doc.status} /></td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(doc.id);
                              openInspectorModal(doc.id);
                            }}
                            className="text-xs font-medium text-[#171817] dark:text-[#B7F357] hover:underline cursor-pointer"
                          >
                            Chunks ({doc.chunk_count})
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* Right: Knowledge Source Inspector */}
        <Card className="lg:col-span-4 p-5 space-y-4">
          {!selectedSource ? (
            <p className="text-xs text-[#777B78] text-center py-10">Select a document to inspect chunks and test AI grounding.</p>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-bold truncate">{selectedSource.title}</h2>
                    <p className="text-[11px] text-[#777B78] mt-0.5">
                      {selectedSource.category} · {formatBytes(selectedSource.file_size_bytes)} · {selectedSource.page_count} pages
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-[#FAFAF8] dark:bg-[#202220] border border-[#E9EAE6] dark:border-[#2A2C29] text-xs">
                <div>
                  <p className="text-[11px] text-[#777B78]">File Size</p>
                  <p className="font-semibold tabular-nums mt-0.5">{formatBytes(selectedSource.file_size_bytes)}</p>
                </div>
                <div>
                  <p className="text-[11px] text-[#777B78]">Pages</p>
                  <p className="font-semibold tabular-nums mt-0.5">{selectedSource.page_count}</p>
                </div>
                <div>
                  <p className="text-[11px] text-[#777B78]">Chunks</p>
                  <p className="font-semibold tabular-nums mt-0.5">{selectedSource.chunk_count}</p>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="text-[#777B78]">Status</span>
                <div className="flex items-center gap-2">
                  <StatusText status={selectedSource.status} />
                  <span className="text-[11px] text-[#777B78]">{formatRelativeTime(selectedSource.updated_at)}</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium">AI Indexing & Health</span>
                  <span className="font-semibold text-[#3F6212] dark:text-[#B7F357] tabular-nums">
                    {selectedSource.accuracy_score}% coverage
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#F4F5F1] dark:bg-[#202220] overflow-hidden">
                  <div
                    className="h-full bg-[#84CC16] rounded-full"
                    style={{ width: `${selectedSource.accuracy_score}%` }}
                  />
                </div>
              </div>

              {/* AI Grounding Test */}
              <div className="p-3.5 rounded-xl bg-[#FAFAF8] dark:bg-[#202220] border border-[#E9EAE6] dark:border-[#2A2C29] space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Sparkles className="w-3.5 h-3.5 text-[#8B7CF6]" />
                  AI Grounding Test
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={groundingQuery}
                    onChange={(e) => setGroundingQuery(e.target.value)}
                    placeholder="Test retrieval prompt..."
                    className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817]"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => runGroundingTest(selectedSource.id, groundingQuery)}
                    disabled={testingGrounding}
                  >
                    Test
                  </Button>
                </div>
                {groundingMatches.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-[#777B78]">
                      Matched Source · Page {groundingMatches[0].pageNumber} ({Math.round(groundingMatches[0].score * 100)}% relevance)
                    </p>
                    <p className="text-[11px] leading-relaxed line-clamp-3 text-[#171817] dark:text-[#F5F6F3]">
                      {groundingMatches[0].content}
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#777B78]">
                    {testingGrounding ? 'Testing chunk retrieval...' : 'No matching excerpt in this document for that query.'}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" size="sm" onClick={() => openInspectorModal(selectedSource.id)}>
                  <Eye className="w-3.5 h-3.5" /> Preview
                </Button>
                <Button variant="secondary" size="sm" onClick={() => openEditDoc(selectedSource)}>
                  <Pencil className="w-3.5 h-3.5" /> Edit
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={reindexingId === selectedSource.id}
                  onClick={() => handleReindex(selectedSource.id)}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reindexingId === selectedSource.id ? 'animate-spin' : ''}`} />
                  {reindexingId === selectedSource.id ? 'Re-indexing...' : 'Re-index'}
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setDeleteTarget(selectedSource)}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </Button>
              </div>
            </>
          )}
        </Card>
      </div>

      {/* Knowledge Source Inspector Modal */}
      <Modal
        open={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        title={inspectorData?.source.title || 'Knowledge Source Inspector'}
        subtitle={
          inspectorData
            ? `${inspectorData.source.category} · ${inspectorData.chunks.length} extracted chunks · Cited ${inspectorData.citationsCount} times`
            : ''
        }
        maxWidth="max-w-3xl"
      >
        {inspectorData && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E9EAE6] dark:border-[#2A2C29] pb-2">
              <div className="flex gap-4 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setInspectorTab('chunks')}
                  className={`py-2 border-b-2 cursor-pointer ${
                    inspectorTab === 'chunks'
                      ? 'border-[#171817] dark:border-[#B7F357] font-semibold'
                      : 'border-transparent text-[#777B78]'
                  }`}
                >
                  Indexed Chunks ({inspectorData.chunks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorTab('raw')}
                  className={`py-2 border-b-2 cursor-pointer ${
                    inspectorTab === 'raw'
                      ? 'border-[#171817] dark:border-[#B7F357] font-semibold'
                      : 'border-transparent text-[#777B78]'
                  }`}
                >
                  Extracted Full Text
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <Button variant="secondary" size="sm" onClick={() => openEditDoc(inspectorData.source)}>
                  <Pencil className="w-3.5 h-3.5" /> Edit
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={reindexingId === inspectorData.source.id}
                  onClick={() => handleReindex(inspectorData.source.id)}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reindexingId === inspectorData.source.id ? 'animate-spin' : ''}`} />
                  Re-index
                </Button>
                <Button variant="danger" size="sm" onClick={() => setDeleteTarget(inspectorData.source)}>
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </Button>
              </div>
            </div>

            {inspectorTab === 'chunks' ? (
              <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-1">
                {inspectorData.chunks.map((c) => (
                  <div
                    key={c.id}
                    className="p-3.5 rounded-xl border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220] space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[11px] text-[#777B78] font-mono">
                      <span>Chunk #{c.chunk_index + 1} · Page {c.page_number}</span>
                      <span>~{c.token_estimate} tokens</span>
                    </div>
                    <p className="text-xs leading-relaxed whitespace-pre-wrap">{c.content}</p>
                  </div>
                ))}
              </div>
            ) : (
              <pre className="p-4 rounded-xl bg-[#FAFAF8] dark:bg-[#202220] border border-[#E9EAE6] dark:border-[#2A2C29] text-xs whitespace-pre-wrap max-h-[55vh] overflow-y-auto font-sans leading-relaxed">
                {inspectorData.source.extracted_text || 'No extracted text available.'}
              </pre>
            )}
          </div>
        )}
      </Modal>

      {/* Manage Categories Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title="Manage Knowledge Categories"
        subtitle="Organize institutional documents by department or admission stage."
      >
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setUploadCategory(c);
                  setCatModalOpen(false);
                }}
                className={`px-3 py-1 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                  uploadCategory === c
                    ? 'bg-[#EEFBD7] dark:bg-[#263315] border-[#D4F09A] dark:border-[#394D1E] text-[#3F6212] dark:text-[#B7F357]'
                    : 'bg-[#FAFAF8] dark:bg-[#202220] border-[#E9EAE6] dark:border-[#2A2C29] hover:bg-[#F4F5F1]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-[#777B78]">
            Click a category to set it as your active upload category. New categories persist automatically once a document is assigned to them.
          </p>
          <form onSubmit={handleAddCategory} className="flex gap-2">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="e.g. International Admissions"
              className="flex-1 px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
            />
            <Button type="submit" variant="primary" size="sm">Add Category</Button>
          </form>
        </div>
      </Modal>

      {/* Edit Document Modal */}
      <Modal open={editDocOpen} onClose={() => setEditDocOpen(false)} title="Edit Document Details">
        <form onSubmit={handleSaveDocEdit} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Document Title *</label>
            <input
              type="text"
              required
              value={editDocTitle}
              onChange={(e) => setEditDocTitle(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Category</label>
            <select
              value={editDocCategory}
              onChange={(e) => setEditDocCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
            >
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditDocOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={savingDoc}>
              {savingDoc ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Delete Document?">
        <div className="space-y-4">
          <p className="text-xs text-[#777B78]">
            This permanently deletes <strong className="text-[#171817] dark:text-[#F5F6F3]">{deleteTarget?.title}</strong> and all indexed chunks from {institution.name}.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button type="button" variant="danger" disabled={deletingDoc} onClick={handleDelete}>
              {deletingDoc ? 'Deleting...' : 'Delete Document'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
