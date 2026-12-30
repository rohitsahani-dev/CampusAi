import React, { useState } from 'react';
import {
  ArrowRight,
  PlayCircle,
  MessageSquare,
  FileSearch,
  Users,
  Mail,
  BarChart3,
  Check,
  ChevronDown,
  Sun,
  Moon,
  Menu,
  X,
} from 'lucide-react';
import { BrandLogo, Button, Card } from '../components/ui/Primitives';
import { EditorialImage } from '../components/ui/EditorialImage';
import { apiRequest } from '../services/api';
import type { AppRoute } from '../types';

interface LandingPageProps {
  onNavigate: (route: AppRoute) => void;
  onDemoLogin: () => Promise<void>;
  isAuthenticated: boolean;
  darkMode: boolean;
  onToggleDark: () => void;
}

const FAQS = [
  {
    q: 'How does CAMPUS AI prevent the assistant from making up college policies?',
    a: 'Every response runs through strict institutional retrieval-augmented generation (RAG). Answers are grounded exclusively in documents uploaded and approved by your institution, with verifiable source and page citations.',
  },
  {
    q: 'Is each college or university’s data isolated from other institutions?',
    a: 'Yes. Every institution operates in a tenant-isolated workspace enforced on the server and database layer. Knowledge documents, student inquiries, and analytics never cross institutional boundaries.',
  },
  {
    q: 'How do we embed the Public Student AI Widget on our college website?',
    a: 'Open Widget & Embed inside your dashboard, customize your brand colors and welcome message, add your allowed domain, and paste the single embed snippet onto your admissions or homepage.',
  },
  {
    q: 'What document formats are supported in the Knowledge Base?',
    a: 'You can upload PDFs, DOCX files, Markdown, CSV, and plain text handbooks. CAMPUS AI extracts text, splits it into searchable chunks, and lets you test retrieval before publishing.',
  },
];

export function LandingPage({
  onNavigate,
  onDemoLogin,
  isAuthenticated,
  darkMode,
  onToggleDark,
}: LandingPageProps) {
  const [mobileNav, setMobileNav] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [leadName, setLeadName] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadInst, setLeadInst] = useState('');
  const [leadMsg, setLeadMsg] = useState('');
  const [leadStatus, setLeadStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submittingLead, setSubmittingLead] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState('');

  const handleLaunchDemo = async () => {
    setDemoLoading(true);
    setDemoError('');
    try {
      await onDemoLogin();
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Unable to open demo workspace right now.');
    } finally {
      setDemoLoading(false);
    }
  };

  const handleLeadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeadStatus(null);
    setSubmittingLead(true);
    try {
      const res = await apiRequest<{ message: string }>('/leads', {
        method: 'POST',
        body: JSON.stringify({
          name: leadName,
          email: leadEmail,
          institutionName: leadInst,
          message: leadMsg,
        }),
      });
      setLeadStatus({ type: 'ok', text: res.message });
      setLeadName('');
      setLeadEmail('');
      setLeadInst('');
      setLeadMsg('');
    } catch (err) {
      setLeadStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit request.',
      });
    } finally {
      setSubmittingLead(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8F6] dark:bg-[#0B0C0D] text-[#141615] dark:text-[#F3F4F2] overflow-x-hidden">
      {/* Subtle Ambient Aura */}
      <div
        className="pointer-events-none fixed inset-x-0 top-0 h-[480px] opacity-30 dark:opacity-15"
        style={{
          background:
            'radial-gradient(ellipse 65% 55% at 75% 15%, rgba(183,243,87,0.28), transparent 70%), radial-gradient(ellipse 50% 45% at 88% 45%, rgba(149,136,250,0.18), transparent 70%)',
        }}
        aria-hidden="true"
      />

      {/* Top Navigation (3-zone contract) */}
      <header className="relative z-20 max-w-[1280px] mx-auto px-5 lg:px-8 h-16 flex items-center justify-between gap-8">
        <a href="#top" className="whitespace-nowrap shrink-0">
          <BrandLogo />
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#777B78] dark:text-[#9CA09C]">
          <a href="#features" className="hover:text-[#171817] dark:hover:text-[#F5F6F3] transition-colors whitespace-nowrap shrink-0">
            Product
          </a>
          <a href="#how-it-works" className="hover:text-[#171817] dark:hover:text-[#F5F6F3] transition-colors whitespace-nowrap shrink-0">
            Solutions
          </a>
          <a href="#pricing" className="hover:text-[#171817] dark:hover:text-[#F5F6F3] transition-colors whitespace-nowrap shrink-0">
            Pricing
          </a>
          <a href="#faq" className="hover:text-[#171817] dark:hover:text-[#F5F6F3] transition-colors whitespace-nowrap shrink-0">
            Resources
          </a>
          <a href="#contact" className="hover:text-[#171817] dark:hover:text-[#F5F6F3] transition-colors whitespace-nowrap shrink-0">
            Contact
          </a>
        </nav>

        <div className="hidden md:flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleDark}
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            className="p-2 rounded-lg text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          {isAuthenticated ? (
            <Button variant="primary" size="md" onClick={() => onNavigate('overview')} className="rounded-full">
              Open Dashboard <ArrowRight className="w-4 h-4" />
            </Button>
          ) : (
            <>
              <Button variant="secondary" size="md" onClick={() => onNavigate('signin')} className="rounded-full">
                Sign In
              </Button>
              <Button variant="primary" size="md" onClick={() => onNavigate('signup')} className="rounded-full">
                Get Started <ArrowRight className="w-4 h-4" />
              </Button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileNav((p) => !p)}
          aria-label="Toggle mobile menu"
          className="md:hidden p-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817]"
        >
          {mobileNav ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
        </button>
      </header>

      {mobileNav && (
        <div className="relative z-20 md:hidden px-5 pb-4 border-b border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817] space-y-2">
          <a href="#features" onClick={() => setMobileNav(false)} className="block py-2 text-sm font-medium">Product</a>
          <a href="#how-it-works" onClick={() => setMobileNav(false)} className="block py-2 text-sm font-medium">Solutions</a>
          <a href="#pricing" onClick={() => setMobileNav(false)} className="block py-2 text-sm font-medium">Pricing</a>
          <a href="#faq" onClick={() => setMobileNav(false)} className="block py-2 text-sm font-medium">Resources</a>
          <a href="#contact" onClick={() => setMobileNav(false)} className="block py-2 text-sm font-medium">Contact</a>
          <button
            type="button"
            onClick={() => {
              onToggleDark();
              setMobileNav(false);
            }}
            className="flex items-center gap-2 py-2 text-sm font-medium text-[#777B78] cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            {darkMode ? 'Light theme' : 'Dark theme'}
          </button>
          <div className="flex gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => onNavigate('signin')} className="flex-1">Sign In</Button>
            <Button variant="primary" size="sm" onClick={() => onNavigate('signup')} className="flex-1">Get Started</Button>
          </div>
        </div>
      )}

      {/* Hero Section */}
      <section id="top" className="relative z-10 max-w-[1280px] mx-auto px-5 lg:px-8 pt-10 pb-16 lg:pt-14 lg:pb-20">
        <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            <p className="inline-block text-xs font-semibold tracking-wide uppercase px-3 py-1 rounded-full bg-[#EEFBD7] dark:bg-[#263315] text-[#3F6212] dark:text-[#B7F357] border border-[#D4F09A] dark:border-[#394D1E]">
              Intelligence for Education
            </p>

            <h1 className="font-display text-[clamp(2.4rem,4.5vw,3.9rem)] font-extrabold leading-[1.06] tracking-tight text-balance">
              Education deserves a{' '}
              <span className="inline-block px-2.5 py-0.5 rounded-xl bg-[#B7F357] text-[#171817]">
                smarter
              </span>{' '}
              operating system.
            </h1>

            <p className="text-base lg:text-lg text-[#777B78] dark:text-[#9CA09C] max-w-xl leading-relaxed">
              Bring admissions, student communication, institutional knowledge, and AI intelligence
              together in one beautifully simple platform.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                variant="primary"
                size="lg"
                onClick={isAuthenticated ? () => onNavigate('overview') : handleLaunchDemo}
                disabled={demoLoading}
                className="rounded-full"
              >
                {demoLoading ? 'Opening Workspace...' : 'Explore CAMPUS AI'}
                <ArrowRight className="w-4 h-4" />
              </Button>
              <a
                href="#how-it-works"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-medium border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817] hover:bg-[#F4F5F1] dark:hover:bg-[#202220] transition-colors whitespace-nowrap"
              >
                <PlayCircle className="w-4 h-4 text-[#777B78]" />
                See how it works
              </a>
            </div>
            {demoError && (
              <p className="text-xs text-red-600 dark:text-red-400">{demoError}</p>
            )}

            <div className="pt-4 border-t border-[#E9EAE6] dark:border-[#2A2C29]">
              <p className="text-xs text-[#777B78] dark:text-[#9CA09C] mb-3">
                Built for forward-thinking colleges & universities
              </p>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-[#171817]/80 dark:text-[#F5F6F3]/80">
                <span>Biratnagar International College</span>
                <span aria-hidden="true" className="text-[#D4D6D2]">·</span>
                <span>Kathmandu School of Technology</span>
                <span aria-hidden="true" className="text-[#D4D6D2]">·</span>
                <span>Multi-Campus Ready</span>
              </div>
            </div>
          </div>

          {/* Right Product Preview Mockup (matching Home_page_da4b7837.png) */}
          <div className="lg:col-span-6 relative">
            <Card className="p-4 lg:p-5 shadow-lg">
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#E9EAE6] dark:border-[#2A2C29]">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-400" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                </div>
                <span className="text-[11px] font-medium text-[#777B78] px-3 py-1 rounded-full bg-[#FAFAF8] dark:bg-[#202220] border border-[#E9EAE6] dark:border-[#2A2C29]">
                  Biratnagar International College · Overview
                </span>
                <span className="text-[11px] font-semibold text-[#3F6212] dark:text-[#B7F357]">Live</span>
              </div>

              <div className="grid grid-cols-3 gap-3 mb-4">
                <div className="p-3 rounded-xl bg-[#FAFAF8] dark:bg-[#202220] border border-[#E9EAE6] dark:border-[#2A2C29]">
                  <p className="text-[11px] text-[#777B78]">Inquiries</p>
                  <p className="font-display text-xl font-bold tabular-nums mt-0.5">2,486</p>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400">+12.8%</p>
                </div>
                <div className="p-3 rounded-xl bg-[#FAFAF8] dark:bg-[#202220] border border-[#E9EAE6] dark:border-[#2A2C29]">
                  <p className="text-[11px] text-[#777B78]">AI Resolution</p>
                  <p className="font-display text-xl font-bold tabular-nums mt-0.5">84.6%</p>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400">+6.2%</p>
                </div>
                <div className="p-3 rounded-xl bg-[#FAFAF8] dark:bg-[#202220] border border-[#E9EAE6] dark:border-[#2A2C29]">
                  <p className="text-[11px] text-[#777B78]">Conversion</p>
                  <p className="font-display text-xl font-bold tabular-nums mt-0.5">23.8%</p>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400">+3.4%</p>
                </div>
              </div>

              {/* Embedded Assistant Preview */}
              <div className="p-3.5 rounded-xl border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">Campus AI Assistant</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('public-widget')}
                    className="text-[11px] font-medium text-[#65A30D] dark:text-[#B7F357] hover:underline cursor-pointer"
                  >
                    Try Live Student Widget →
                  </button>
                </div>
                <div className="flex justify-end">
                  <div className="px-3 py-1.5 rounded-xl bg-[#E8FBBF] text-[#171817] text-xs font-medium">
                    What are the admission requirements for BIT?
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29] text-xs space-y-1.5">
                  <p className="font-medium">To apply for BIT at Biratnagar International College:</p>
                  <p className="text-[#777B78] dark:text-[#9CA09C]">• Completed +2 or equivalent (minimum 45% or GPA 2.0)</p>
                  <p className="text-[#777B78] dark:text-[#9CA09C]">• Official academic transcripts & citizenship ID</p>
                  <p className="text-[11px] text-[#8B7CF6] font-medium pt-1">
                    Source: Admission Guidelines 2026.pdf · Page 2
                  </p>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </section>

      {/* Complete Solution Section */}
      <section id="features" className="relative z-10 max-w-[1280px] mx-auto px-5 lg:px-8 py-14 border-t border-[#E9EAE6] dark:border-[#2A2C29]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="font-display text-2xl lg:text-3xl font-bold tracking-tight">
              A complete solution for modern education
            </h2>
            <p className="text-sm text-[#777B78] dark:text-[#9CA09C] mt-1.5 max-w-xl">
              From grounded AI admissions answers to automated CRM follow-ups, every module shares one source of truth.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={handleLaunchDemo}>
            Explore Live Workspace →
          </Button>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            {
              icon: <MessageSquare className="w-4 h-4 text-[#3F6212]" />,
              bg: 'bg-[#EEFBD7]',
              title: 'AI Admissions Assistant',
              desc: 'Answer student queries 24/7 with verifiable citations.',
            },
            {
              icon: <FileSearch className="w-4 h-4 text-[#6D28D9]" />,
              bg: 'bg-[#F1EEFE]',
              title: 'Intelligent Document Search',
              desc: 'Upload PDFs and handbooks for instant semantic indexing.',
            },
            {
              icon: <Users className="w-4 h-4 text-[#3F6212]" />,
              bg: 'bg-[#EEFBD7]',
              title: 'Student Inquiry CRM',
              desc: 'Track applicants from first question to final enrollment.',
            },
            {
              icon: <Mail className="w-4 h-4 text-[#6D28D9]" />,
              bg: 'bg-[#F1EEFE]',
              title: 'Automated Workflows',
              desc: 'Classify leads and trigger document reminders automatically.',
            },
            {
              icon: <BarChart3 className="w-4 h-4 text-[#3F6212]" />,
              bg: 'bg-[#EEFBD7]',
              title: 'Institution Analytics',
              desc: 'Measure funnel conversion, AI resolution, and top topics.',
            },
          ].map((f) => (
            <Card key={f.title} className="p-4 hover:border-[#D4D6D2] dark:hover:border-[#3A3D39] transition-colors">
              <div className={`w-9 h-9 rounded-lg ${f.bg} flex items-center justify-center mb-3`}>
                {f.icon}
              </div>
              <h3 className="font-display text-sm font-semibold mb-1">{f.title}</h3>
              <p className="text-xs text-[#777B78] dark:text-[#9CA09C] leading-relaxed">{f.desc}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="cv-auto relative z-10 max-w-[1280px] mx-auto px-5 lg:px-8 py-14 border-t border-[#E9EAE6] dark:border-[#2A2C29]">
        <div className="grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-3">
            <span className="inline-block text-[11px] font-semibold uppercase tracking-wide px-2.5 py-1 rounded-md bg-[#EEFBD7] dark:bg-[#263315] text-[#3F6212] dark:text-[#B7F357] mb-3">
              How It Works
            </span>
            <h2 className="font-display text-2xl lg:text-3xl font-bold tracking-tight">
              Get started in 3 simple steps.
            </h2>
          </div>

          <div className="lg:col-span-5 grid sm:grid-cols-3 gap-4">
            {[
              { n: '1', title: 'Upload Your Documents', desc: 'Add admission PDFs, fee tables, and academic calendars.' },
              { n: '2', title: 'AI Indexes & Grounds', desc: 'Chunks and verifies every source before publishing.' },
              { n: '3', title: 'Transform Admissions', desc: 'Deploy the chat widget and manage leads in one CRM.' },
            ].map((step) => (
              <div key={step.n} className="space-y-2">
                <span className="inline-flex w-7 h-7 rounded-full bg-[#B7F357] text-[#171817] text-xs font-bold items-center justify-center tabular-nums">
                  {step.n}
                </span>
                <h3 className="font-display text-sm font-semibold">{step.title}</h3>
                <p className="text-xs text-[#777B78] dark:text-[#9CA09C] leading-relaxed">{step.desc}</p>
              </div>
            ))}
          </div>

          <div className="lg:col-span-4">
            <div className="group relative rounded-2xl overflow-hidden border border-[#262A2D] bg-[#131517] text-white min-h-[240px] flex flex-col justify-end">
              <img
                src="/src/assets/images/landing_library_collaboration_1798378730214.jpg"
                alt="Higher education students collaborating with laptops in a modern library"
                referrerPolicy="no-referrer"
                loading="lazy"
                className="absolute inset-0 w-full h-full object-cover opacity-60 transition-transform duration-500 ease-out group-hover:scale-[1.03] motion-reduce:transform-none"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C0D] via-[#0B0C0D]/72 to-[#0B0C0D]/15" />
              <div className="relative z-10 p-6 space-y-3">
                <h3 className="font-display text-lg font-bold leading-snug">
                  Make your institution ready for the future.
                </h3>
                <p className="text-xs text-[#D4D8D5]">
                  Launch your college’s isolated AI workspace in under two minutes.
                </p>
                <Button variant="lime" size="md" onClick={() => onNavigate('signup')} className="rounded-full">
                  Start Building Smarter <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Campus & Learning Spaces Editorial Gallery */}
      <section className="cv-auto relative z-10 max-w-[1280px] mx-auto px-5 lg:px-8 py-14 border-t border-[#E3E6E1] dark:border-[#262A2D]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 mb-8">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4D7C0F] dark:text-[#B7F357] mb-1.5">
              Modern Education
            </p>
            <h2 className="font-display text-2xl lg:text-3xl font-bold tracking-tight text-balance">
              Built for every space across campus
            </h2>
            <p className="text-sm text-[#626764] dark:text-[#98A09C] mt-1.5 leading-relaxed">
              From admissions advising offices and lecture halls to research libraries and computer labs, CAMPUS AI keeps staff and students aligned.
            </p>
          </div>
          <p className="text-[11px] text-[#626764] dark:text-[#98A09C] shrink-0">
            Illustrative higher-education photography
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Featured Wide Campus Courtyard */}
          <figure className="group lg:col-span-7 relative rounded-2xl overflow-hidden border border-[#E3E6E1] dark:border-[#262A2D] bg-[#131517] min-h-[260px] lg:min-h-[360px]">
            <EditorialImage
              src="/src/assets/images/campus_courtyard_life_1798605519617.jpg"
              alt="Students walking across a modern university courtyard at golden hour"
              className="absolute inset-0 w-full h-full"
              imgClassName="group-hover:scale-[1.03]"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C0D]/90 via-[#0B0C0D]/30 to-transparent pointer-events-none" />
            <figcaption className="relative z-10 h-full flex flex-col justify-end p-5 sm:p-6">
              <p className="text-[11px] font-medium text-[#B7F357] tracking-wide mb-1">
                Student Life · Public Portal
              </p>
              <h3 className="font-display text-lg sm:text-xl font-bold text-white leading-snug">
                Always-on answers for prospective students
              </h3>
              <p className="text-xs text-[#D4D8D5] mt-1 max-w-md">
                Give applicants clear program, scholarship, and intake guidance the moment they discover your institution.
              </p>
            </figcaption>
          </figure>

          {/* Supporting 2x2 Editorial Grid */}
          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              {
                src: '/src/assets/images/university_library_interior_1798605518639.jpg',
                alt: 'Modern university library reading room with students researching',
                eyebrow: 'Knowledge Base',
                title: 'Verified Handbooks',
              },
              {
                src: '/src/assets/images/campus_lecture_hall_1798605517424.jpg',
                alt: 'University lecture hall with warm oak seating and natural daylight',
                eyebrow: 'Academics',
                title: 'Cohort Pipeline',
              },
              {
                src: '/src/assets/images/computer_science_lab_1798605517324.jpg',
                alt: 'University computer science and technology lab with students working',
                eyebrow: 'Analytics',
                title: 'Real-Time Insights',
              },
              {
                src: '/src/assets/images/faculty_mentoring_students_1798605518245.jpg',
                alt: 'Faculty advisor mentoring two university students at a seminar table',
                eyebrow: 'Team & RBAC',
                title: 'Faculty Collaboration',
              },
            ].map((item) => (
              <figure
                key={item.title}
                className="group relative rounded-2xl overflow-hidden border border-[#E3E6E1] dark:border-[#262A2D] bg-[#131517] aspect-[4/3] sm:aspect-auto sm:min-h-[172px]"
              >
                <EditorialImage
                  src={item.src}
                  alt={item.alt}
                  className="absolute inset-0 w-full h-full"
                  imgClassName="group-hover:scale-[1.04]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C0D]/88 via-[#0B0C0D]/28 to-transparent pointer-events-none" />
                <figcaption className="relative z-10 h-full flex flex-col justify-end p-4">
                  <p className="text-[10px] font-medium text-[#C5C9C6] tracking-wide">
                    {item.eyebrow}
                  </p>
                  <p className="font-display text-sm font-bold text-white leading-tight mt-0.5">
                    {item.title}
                  </p>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="cv-auto relative z-10 max-w-[1280px] mx-auto px-5 lg:px-8 py-14 border-t border-[#E9EAE6] dark:border-[#2A2C29]">
        <div className="mb-8">
          <h2 className="font-display text-2xl lg:text-3xl font-bold tracking-tight">Transparent institutional pricing</h2>
          <p className="text-sm text-[#777B78] dark:text-[#9CA09C] mt-1">
            Start free with core admissions tools, or scale across multiple campuses.
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-5">
          {[
            {
              name: 'Starter Campus',
              audience: 'For single-department pilots',
              price: '$0',
              cadence: '/ month',
              features: ['Up to 500 AI student conversations/mo', '25 Knowledge Base documents (1 GB)', 'Embeddable Public Chat Widget', '3 Admissions team seats'],
              cta: 'Start Free',
              highlight: false,
            },
            {
              name: 'Enterprise Starter',
              audience: 'For growing colleges & admissions teams',
              price: '$149',
              cadence: '/ month',
              features: ['5,000 AI student conversations/mo', '500 Knowledge Base documents (10 GB)', 'Workflow Automations & CRM Intelligence', '25 Team seats with RBAC permissions'],
              cta: 'Get Started',
              highlight: true,
            },
            {
              name: 'University Network',
              audience: 'For multi-campus institutions',
              price: '$449',
              cadence: '/ month',
              features: ['Unlimited AI conversations & custom quotas', 'Multi-institution switcher & isolation', 'Audit logs, 2FA enforcement & SSO', 'Dedicated onboarding & SLA support'],
              cta: 'Request Demo',
              highlight: false,
            },
          ].map((plan) => (
            <Card
              key={plan.name}
              className={`p-6 flex flex-col justify-between ${
                plan.highlight ? 'border-[#171817] dark:border-[#B7F357] ring-1 ring-[#171817]/10' : ''
              }`}
            >
              <div>
                <p className="text-xs font-medium text-[#777B78]">{plan.audience}</p>
                <h3 className="font-display text-lg font-bold mt-1">{plan.name}</h3>
                <div className="flex items-baseline gap-1 mt-3 mb-5">
                  <span className="font-display text-3xl font-extrabold tabular-nums">{plan.price}</span>
                  <span className="text-xs text-[#777B78]">{plan.cadence}</span>
                </div>
                <ul className="space-y-2.5 text-xs mb-6">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-[#65A30D] dark:text-[#B7F357] shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Button
                variant={plan.highlight ? 'lime' : 'secondary'}
                onClick={() => onNavigate('signup')}
                className="w-full"
              >
                {plan.cta}
              </Button>
            </Card>
          ))}
        </div>
      </section>

      {/* FAQ + Contact */}
      <section id="faq" className="cv-auto relative z-10 max-w-[1280px] mx-auto px-5 lg:px-8 py-14 border-t border-[#E9EAE6] dark:border-[#2A2C29]">
        <div className="grid lg:grid-cols-12 gap-10">
          <div className="lg:col-span-6 space-y-3">
            <h2 className="font-display text-2xl font-bold tracking-tight mb-4">Frequently asked questions</h2>
            {FAQS.map((item, idx) => {
              const open = openFaq === idx;
              return (
                <Card key={item.q} className="overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(open ? null : idx)}
                    aria-expanded={open}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-semibold cursor-pointer"
                  >
                    <span>{item.q}</span>
                    <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
                  </button>
                  {open && (
                    <div className="px-4 pb-4 text-xs text-[#777B78] dark:text-[#9CA09C] leading-relaxed">
                      {item.a}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>

          <div id="contact" className="lg:col-span-6">
            <Card className="p-6">
              <h2 className="font-display text-xl font-bold tracking-tight">Schedule an institutional walkthrough</h2>
              <p className="text-xs text-[#777B78] dark:text-[#9CA09C] mt-1 mb-4">
                Tell us about your college or university and we’ll prepare a tailored setup.
              </p>
              <form onSubmit={handleLeadSubmit} className="space-y-3">
                {leadStatus && (
                  <div
                    className={`p-3 rounded-lg text-xs border ${
                      leadStatus.type === 'ok'
                        ? 'bg-[#EEFBD7] border-[#D4F09A] text-[#3F6212]'
                        : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    {leadStatus.text}
                  </div>
                )}
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Your Name *</label>
                    <input
                      type="text"
                      required
                      value={leadName}
                      onChange={(e) => setLeadName(e.target.value)}
                      placeholder="Dr. Anisha Sharma"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Work Email *</label>
                    <input
                      type="email"
                      required
                      value={leadEmail}
                      onChange={(e) => setLeadEmail(e.target.value)}
                      placeholder="anisha@college.edu"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Institution Name *</label>
                  <input
                    type="text"
                    required
                    value={leadInst}
                    onChange={(e) => setLeadInst(e.target.value)}
                    placeholder="Biratnagar International College"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Goals & Questions</label>
                  <textarea
                    rows={3}
                    value={leadMsg}
                    onChange={(e) => setLeadMsg(e.target.value)}
                    placeholder="Tell us about your annual student inquiry volume or programs..."
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                  />
                </div>
                <Button type="submit" variant="primary" disabled={submittingLead} className="w-full">
                  {submittingLead ? 'Sending Request...' : 'Request Institutional Demo'}
                </Button>
              </form>
            </Card>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="max-w-[1280px] mx-auto px-5 lg:px-8 py-8 border-t border-[#E9EAE6] dark:border-[#2A2C29] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#777B78]">
        <div className="flex items-center gap-6">
          <BrandLogo />
          <a href="#features" className="hover:text-[#171817] dark:hover:text-[#F5F6F3]">Product</a>
          <a href="#pricing" className="hover:text-[#171817] dark:hover:text-[#F5F6F3]">Pricing</a>
          <button type="button" onClick={() => onNavigate('public-widget')} className="hover:text-[#171817] dark:hover:text-[#F5F6F3] cursor-pointer">
            Student Widget Demo
          </button>
        </div>
        <p>© 2026 CAMPUS AI. All rights reserved.</p>
      </footer>
    </div>
  );
}
