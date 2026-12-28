import { Fragment } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { usePick } from '../lib/pick.js';
import { originProjectId } from '../lib/projects.js';
import { placeForPath } from '../lib/modules.js';
import { explicitScope } from '../lib/projectscope.js';
import { useStore } from '../lib/store.js';
import { useArabic } from '../lib/lang.js';

/** Block a stale bookmarked project, rather than mounting a writable tool for another project. */
export default function ProjectRouteGate({ children }) {
  const { pathname, search } = useLocation();
  const [projects] = useStore('projects', []);
  const arabic = useArabic();
  const scope = explicitScope(pathname, search);
  const picked = usePick();
  const place = placeForPath(pathname, search);
  const tool = place && place.id !== 'settings';
  const origin = tool ? originProjectId(pathname, search) : null;
  const implicitId = tool ? (picked !== null ? picked : origin) : null;
  const requested = scope ? scope.id : implicitId;
  const missing = scope ? scope.id !== null : Boolean(implicitId);
  if (missing && !(projects || []).some(p => p?.id === requested)) {
    return <main className="mx-auto max-w-xl p-5 pb-24" role="alert" data-project-unavailable>
      <h1 className="text-xl font-bold">{arabic ? 'المشروع غير متاح' : 'Project unavailable'}</h1>
      <p className="my-3">{arabic ? 'هذا المشروع غير موجود أو لم تتم مزامنته بعد. لم يتم فتح أي مشروع آخر.' : 'This project does not exist or has not synced yet. No other project has been opened.'}</p>
      <Link className="btn-primary inline-flex" to="/projects">{arabic ? 'اختر مشروعًا' : 'Choose a project'}</Link>
    </main>;
  }
  // A different URL project is a new workspace, including drafts and async tool state.
  return <Fragment key={scope ? scope.id === null ? 'standalone' : 'project:' + scope.id : tool && implicitId !== null ? 'pick:' + implicitId : 'default'}>{children}</Fragment>;
}
