import { AlertTriangle } from 'lucide-react';

export default function ApiErrorBanner({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <p className="font-medium">Impossible de joindre le serveur</p>
        <p className="text-red-700">{message}</p>
        <p className="mt-1 text-xs text-red-600">Les données affichées peuvent être anciennes.</p>
      </div>
    </div>
  );
}
