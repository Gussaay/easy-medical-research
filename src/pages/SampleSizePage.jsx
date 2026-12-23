import { Page } from '../components/ui.jsx';
import SampleSize from '../components/SampleSize.jsx';

// The calculator on its own, for a quick answer with no proposal open.
export default function SampleSizePage() {
  return (
    <Page title="Sample size" subtitle="Eight common designs. The sentence under the result is ready for your methods section.">
      <SampleSize />
    </Page>
  );
}
