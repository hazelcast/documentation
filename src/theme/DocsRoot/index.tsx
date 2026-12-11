import React, {type ReactNode} from 'react';
import DocsRoot from '@theme-original/DocsRoot';
import NotFoundContent from '@theme/NotFound/Content';
import type DocsRootType from '@theme/DocsRoot';
import type {WrapperProps} from '@docusaurus/types';

type Props = WrapperProps<typeof DocsRootType>;

// Wrapped to add a `*` route that shows the not-found page for `/<id>/<unknown>/`.
// Without it, no version route matches that URL, and the page renders blank.
// Standard Docusaurus serves the newest release at `/<id>/`, which catches these URLs, but we give every version an explicit path (src/docsPlugins.ts).
export default function DocsRootWrapper(props: Props): ReactNode {
  return <DocsRoot {...props} route={{...props.route, routes: [...props.route.routes!, {path: '*', component: NotFoundContent}]}}/>;
}
