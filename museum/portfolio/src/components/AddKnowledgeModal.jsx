import React, { useState } from 'react';

export default function AddKnowledgeModal({ open, close, onSubmitEntry }) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [category, setCategory] = useState('');
  const [sourceCitation, setSourceCitation] = useState('');
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSubmit = (event) => {
    event.preventDefault();
    const q = question.trim();
    const a = answer.trim();
    const c = category.trim();
    const s = sourceCitation.trim();

    if (q.length < 8) {
      setError('Please enter a question of at least 8 characters.');
      return;
    }
    if (a.length < 12) {
      setError('Please provide a grounded answer of at least 12 characters.');
      return;
    }
    if (!c || !s) {
      setError('Category and Source Citation are required.');
      return;
    }

    onSubmitEntry({ question: q, answer: a, category: c, sourceCitation: s });
    setQuestion('');
    setAnswer('');
    setCategory('');
    setSourceCitation('');
    setError('');
    close();
  };

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center p-4 bg-black/80 backdrop-blur-md"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="addEntryTitle"
        className="w-full max-w-[620px] max-h-[90vh] overflow-auto border border-[#d7ad72]/60 bg-[#101619] text-[#ece8dc] p-6 md:p-8 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="eyebrow">Live Index · AI Chat + 3D Museum</div>
            <h2 id="addEntryTitle" className="mt-2 font-serif text-3xl font-normal">
              Add knowledge entry.
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={close}
            className="w-9 h-9 border border-white/25 hover:border-[#d7ad72] text-xl leading-none cursor-pointer"
          >
            ×
          </button>
        </div>

        <p className="mt-2 mb-5 text-xs leading-relaxed text-[#a9aaa1]">
          Submitting immediately indexes this Q&A entry for the Stage 02 AI Research
          Chat and spawns a new interactive 3D frame inside Stage 03 Museum below.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="addQuestion"
              className="block mb-1.5 font-mono text-[10px] tracking-[0.14em] uppercase text-[#a9c8b3]"
            >
              Question
            </label>
            <input
              id="addQuestion"
              required
              autoFocus
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. How does our team review new documentation sources?"
              className="w-full p-3 border border-white/20 bg-[#0b1012] text-sm text-[#ece8dc]"
            />
          </div>

          <div>
            <label
              htmlFor="addAnswer"
              className="block mb-1.5 font-mono text-[10px] tracking-[0.14em] uppercase text-[#a9c8b3]"
            >
              Answer
            </label>
            <textarea
              id="addAnswer"
              required
              rows={4}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Write a clear, source-backed answer…"
              className="w-full p-3 border border-white/20 bg-[#0b1012] text-sm text-[#ece8dc]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="addCategory"
                className="block mb-1.5 font-mono text-[10px] tracking-[0.14em] uppercase text-[#a9c8b3]"
              >
                Category
              </label>
              <input
                id="addCategory"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="e.g. Retrieval / Workflow"
                className="w-full p-3 border border-white/20 bg-[#0b1012] text-sm text-[#ece8dc]"
              />
            </div>

            <div>
              <label
                htmlFor="addCitation"
                className="block mb-1.5 font-mono text-[10px] tracking-[0.14em] uppercase text-[#a9c8b3]"
              >
                Source Citation
              </label>
              <input
                id="addCitation"
                required
                value={sourceCitation}
                onChange={(e) => setSourceCitation(e.target.value)}
                placeholder="URL, section anchor, or handbook page"
                className="w-full p-3 border border-white/20 bg-[#0b1012] text-sm text-[#ece8dc]"
              />
            </div>
          </div>

          {error && (
            <p className="text-xs text-[#ff9f94]" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="museum-btn w-full">
            ＋ Add to Database & Spawn Exhibit ↗
          </button>
        </form>
      </section>
    </div>
  );
}
