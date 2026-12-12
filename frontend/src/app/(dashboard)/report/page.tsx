export default function ReportPage() {
  return (
    <div className="max-w-xl space-y-4">
      <h1 className="text-2xl font-semibold">Report an issue</h1>
      <p>Tell us what went wrong and what you expected to happen. Steps to reproduce are helpful.</p>
      <p>
        Reports are public on GitHub and require a GitHub account. Avoid including private information or credentials.
      </p>
      <a
        className="inline-block rounded border px-4 py-2"
        href="https://github.com/k1dkev/KevBot/issues/new"
        target="_blank"
        rel="noopener noreferrer"
      >
        Open GitHub issue
      </a>
    </div>
  );
}
