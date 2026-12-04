import React from 'react';
import { FileText, Download, Calendar, Play, CheckCircle2, Clock } from 'lucide-react';
import { DocumentListSkeleton } from '../Editor/EditorSkeletons';

export const DocumentList = ({ documents, loading = false, searchQuery = '', fileFilter = 'all', onSelectDocument, onDownloadDocument }) => {
  if (loading) {
    return <DocumentListSkeleton rows={4} />;
  }

  if (!documents || documents.length === 0) {
    const isFiltered = Boolean(searchQuery.trim()) || fileFilter !== 'all';
    return (
      <div className="text-center py-14 bg-white border border-dashed border-slate-200 rounded-2xl p-8">
        <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
          <FileText className="w-6 h-6" />
        </div>
        <h4 className="font-bold text-base text-slate-900">
          {isFiltered ? 'No matching documents' : 'No documents yet'}
        </h4>
        <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
          {isFiltered
            ? 'Try clearing your search or format filter to see all documents.'
            : 'Upload a PDF or DOCX file above to open it in the AI Agent Workspace.'}
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden border border-slate-200 rounded-2xl bg-white shadow-2xs">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50/80 border-b border-slate-200/80">
              <th className="py-3 px-5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Document</th>
              <th className="py-3 px-4 text-[11px] font-bold uppercase tracking-wider text-slate-500">Format</th>
              <th className="py-3 px-4 text-[11px] font-bold uppercase tracking-wider text-slate-500">Status</th>
              <th className="py-3 px-4 text-[11px] font-bold uppercase tracking-wider text-slate-500">Activity</th>
              <th className="py-3 px-5 text-[11px] font-bold uppercase tracking-wider text-slate-500 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {documents.map((doc) => {
              const isFinalized = (doc.pipeline_stage || 1) === 4 || doc.pipeline_status === 'Finalized';
              const isPdf = doc.file_type?.toLowerCase() === 'pdf';

              return (
                <tr
                  key={doc.id}
                  onClick={() => onSelectDocument(doc)}
                  className="hover:bg-slate-50/90 transition-colors cursor-pointer group"
                >
                  <td className="py-3.5 px-5">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                        isPdf
                          ? 'bg-red-50 border-red-100 text-red-600'
                          : 'bg-blue-50 border-blue-100 text-blue-600'
                      }`}>
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span
                          className="font-bold text-slate-900 text-sm truncate block max-w-[200px] sm:max-w-xs group-hover:text-brand-600 transition-colors"
                          title={doc.name}
                        >
                          {doc.name}
                        </span>
                        {doc.has_edited_version && (
                          <span className="text-[10px] font-semibold text-emerald-600">
                            Edited version active
                          </span>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                      isPdf
                        ? 'bg-red-50 text-red-700 border-red-200/70'
                        : 'bg-blue-50 text-blue-700 border-blue-200/70'
                    }`}>
                      {doc.file_type}
                    </span>
                  </td>
                  <td className="py-3.5 px-4">
                    {isFinalized ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                        <CheckCircle2 className="w-3 h-3" />
                        Finalized
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/70">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                        In Progress
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="flex flex-col text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        {doc.upload_date}
                      </span>
                      {doc.last_edited_date && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 mt-0.5">
                          <Clock className="w-3 h-3" /> Edited {doc.last_edited_date}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3.5 px-5 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="flex justify-end items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectDocument(doc)}
                        className="px-3 py-1.5 rounded-lg font-bold text-xs flex items-center gap-1.5 transition cursor-pointer bg-brand-600 hover:bg-brand-700 text-white shadow-2xs"
                        title="Open in AI Workspace"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Open</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDownloadDocument(doc)}
                        className="p-1.5 text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-200 rounded-lg transition bg-white cursor-pointer"
                        title="Download Document"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
