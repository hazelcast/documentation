import React, {type ReactNode} from 'react';
import clsx from 'clsx';
import Link from '@docusaurus/Link';
import type {Props} from '@theme/NotFound/Content';
import Heading from '@theme/Heading';

// Ejected to replace the stock text, which asks the reader to contact the owner of the linking site. Readers and AI
// agents that guess a URL land here, so the page points to the search and to the indexes instead. It matches the
// Markdown 404 in netlify/lib/not-found.js. `pathname://`: llms.txt and the sitemap are written after the build's
// link check.
export default function NotFoundContent({className}: Props): ReactNode {
  return (
    <main className={clsx('container margin-vert--xl', className)}>
      <div className="row">
        <div className="col col--6 col--offset-3">
          <Heading as="h1" className="hero__title">
            Page not found
          </Heading>
          <p>There is no page at this URL in the Hazelcast documentation. To find the page you need, use the search, or one of these indexes:</p>
          <ul>
            <li>
              <Link href="pathname:///llms.txt" target="_self">llms.txt</Link>: every page in the current release of each
              product, and a link to the index of each version
            </li>
            <li>
              <Link href="pathname:///sitemap.xml" target="_self">Sitemap</Link>: the URL of every page in the current release of
              each product, and of pages that exist only in an older release
            </li>
          </ul>
        </div>
      </div>
    </main>
  );
}
