# Second Brain

**A personal AI-powered knowledge management system.**

Second Brain is a full-stack web application designed to help users organize, search, and interact with their personal knowledge. The goal is to create a centralized knowledge base where users can upload documents and retrieve information through natural language queries.

The application is being developed with a focus on secure document storage, semantic search, and retrieval-augmented generation (RAG).

> **Project Status:** Under active development. Authentication, document management, and private PDF storage are implemented. AI-powered document processing and retrieval are planned.

---

## Overview

Managing information across lecture notes, research papers, and technical documents can make retrieving specific information difficult.

Second Brain aims to address this by allowing users to build a personal knowledge base and eventually interact with its contents through an AI-powered interface.

### Current Features

- **Authentication:** User registration, login, email confirmation, and session management.
- **PDF Upload:** Upload PDF documents directly to private Supabase Storage.
- **File Validation:** Validate file type, size, and PDF file signatures.
- **Upload Progress:** Real-time upload progress with cancellation support.
- **Document Library:** View, download, and delete uploaded documents.
- **Secure Storage:** User-specific document access enforced through Supabase Storage policies.
- **Dashboard:** Document statistics and recently uploaded documents.

### Planned Features

- PDF text extraction with page-level information.
- Text chunking and vector embeddings.
- AI-powered question answering using retrieval-augmented generation.
- Source citations linking generated answers to original documents.
- Semantic search across uploaded documents.
- AI-generated document summaries.

---

## Technology Stack

| Technology | Purpose |
|---|---|
| Next.js | Full-stack application framework |
| React | User interface |
| TypeScript | Static typing |
| Tailwind CSS | Styling |
| Supabase Auth | User authentication |
| Supabase PostgreSQL | Relational database |
| Supabase Storage | Private document storage |
| Row Level Security | Data access control |
| Google Gemini | Planned AI generation and embeddings |
| Vercel | Planned deployment platform |

---

## Architecture

The project follows a feature-oriented architecture that separates application routing, UI components, business logic, and infrastructure.

```text
src/
├── app/                    # Application routes and API handlers
├── components/
│   └── ui/                 # Shared UI components
├── features/
│   ├── auth/               # Authentication components
│   ├── dashboard/          # Dashboard functionality
│   └── library/            # Document library and upload UI
├── services/
│   ├── auth/               # Authentication actions
│   └── documents/          # Document business logic
├── lib/
│   ├── documents/          # Document utilities and validation
│   └── supabase/           # Supabase clients and session handling
└── types/                  # Shared TypeScript types

supabase/
└── migrations/             # Database and Storage migrations

docs/                       # Project documentation
```

---

## Document Processing Pipeline

The planned AI document processing architecture:

```text
PDF Upload
    |
    v
Private Supabase Storage
    |
    v
PDF Text Extraction
    |
    v
Text Chunking
    |
    v
Gemini Embeddings
    |
    v
Vector Storage (pgvector)
    |
    v
Semantic Retrieval
    |
    v
Gemini Language Model
    |
    v
Generated Answer with Citations
```

The upload and storage components are implemented. Text extraction, embedding generation, and retrieval are planned development stages.

---

## Getting Started

### Prerequisites

- Node.js
- pnpm
- A Supabase account
- A configured Supabase project

### 1. Clone the repository

```bash
git clone https://github.com/warshi1h/second-brain.git
cd second-brain
```

### 2. Install dependencies

```bash
pnpm install
```

### 3. Configure environment variables

Create a `.env.local` file in the project root.

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key
```

Never commit `.env.local` or expose private credentials.

### 4. Configure Supabase

Authenticate and link the Supabase CLI to your project:

```bash
pnpm exec supabase login
pnpm exec supabase link --project-ref YOUR_PROJECT_REF
```

Apply the database and Storage migrations:

```bash
pnpm exec supabase db push --remote
```

This configures the database schema, security policies, and private document storage bucket.

### 5. Start the development server

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Security

Security and user data isolation are fundamental parts of the application.

- Private Supabase Storage bucket for uploaded documents.
- Row Level Security on user-owned database records.
- Storage policies enforce user-specific document access.
- Server-side authentication and ownership verification.
- Server-generated document identifiers and storage paths.
- Short-lived signed URLs for document downloads.
- Client-side and server-side file validation.
- No service-role credentials exposed to the browser.

---

## Development Roadmap

| Feature | Status |
|---|---|
| Project foundation | Completed |
| Dashboard interface | Completed |
| Supabase integration | Completed |
| Database schema and RLS | Completed |
| Authentication | Completed |
| PDF upload and management | Completed |
| PDF text extraction | Planned |
| Text chunking and embeddings | Planned |
| Retrieval-augmented generation | Planned |
| AI-powered chat | Planned |
| Semantic search | Planned |
| Document summarization | Planned |
| Production deployment | Planned |

---

## Project Objective

The long-term objective is to build a personal knowledge system that connects documents, retrieves relevant information, and enables users to interact with their accumulated knowledge through AI.

Second Brain aims to make personal knowledge more organized, searchable, and accessible.

---

## Author

**Warshith**

Computer Science and Engineering Student

- GitHub: [warshi1h](https://github.com/warshi1h)

---

*Second Brain — A personal knowledge system powered by AI.*