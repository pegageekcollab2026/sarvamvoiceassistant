// Registers every Cosmos icon the component shows, in both Cosmos icon sets. The portal theme chooses the
// set (base['icon-set']): budicon by default, streamline in themes such as the self-service portal's. An
// icon missing from the theme's set renders empty.
import { registerIcon } from '@pega/cosmos-react-core';
import * as micIcon from '@pega/cosmos-react-core/lib/components/Icon/icons/mic.icon';
import * as micOffIcon from '@pega/cosmos-react-core/lib/components/Icon/icons/mic-off.icon';
import * as chatIcon from '@pega/cosmos-react-core/lib/components/Icon/icons/chat.icon';
import * as sendIcon from '@pega/cosmos-react-core/lib/components/Icon/icons/send.icon';
import * as timesIcon from '@pega/cosmos-react-core/lib/components/Icon/icons/times.icon';
import * as checkIcon from '@pega/cosmos-react-core/lib/components/Icon/icons/check.icon';
import * as pauseIcon from '@pega/cosmos-react-core/lib/components/Icon/icons/pause.icon';
import * as playIcon from '@pega/cosmos-react-core/lib/components/Icon/icons/play.icon';
import * as polarisSolidIcon from '@pega/cosmos-react-core/lib/components/Icon/icons/polaris-solid.icon';
import * as globeIcon from '@pega/cosmos-react-core/lib/components/Icon/icons/globe.icon';
import * as clipboardCheckIcon from '@pega/cosmos-react-core/lib/components/Icon/icons/clipboard-check.icon';
import * as micLine from '@pega/cosmos-react-core/lib/components/Icon/streamline-icons/mic.icon';
import * as micOffLine from '@pega/cosmos-react-core/lib/components/Icon/streamline-icons/mic-off.icon';
import * as chatLine from '@pega/cosmos-react-core/lib/components/Icon/streamline-icons/chat.icon';
import * as sendLine from '@pega/cosmos-react-core/lib/components/Icon/streamline-icons/send.icon';
import * as timesLine from '@pega/cosmos-react-core/lib/components/Icon/streamline-icons/times.icon';
import * as checkLine from '@pega/cosmos-react-core/lib/components/Icon/streamline-icons/check.icon';
import * as pauseLine from '@pega/cosmos-react-core/lib/components/Icon/streamline-icons/pause.icon';
import * as playLine from '@pega/cosmos-react-core/lib/components/Icon/streamline-icons/play.icon';
import * as polarisSolidLine from '@pega/cosmos-react-core/lib/components/Icon/streamline-icons/polaris-solid.icon';
import * as globeLine from '@pega/cosmos-react-core/lib/components/Icon/streamline-icons/globe.icon';
import * as clipboardCheckLine from '@pega/cosmos-react-core/lib/components/Icon/streamline-icons/clipboard-check.icon';

registerIcon(
  micIcon,
  micOffIcon,
  chatIcon,
  sendIcon,
  timesIcon,
  checkIcon,
  pauseIcon,
  playIcon,
  polarisSolidIcon,
  globeIcon,
  clipboardCheckIcon,
  micLine,
  micOffLine,
  chatLine,
  sendLine,
  timesLine,
  checkLine,
  pauseLine,
  playLine,
  polarisSolidLine,
  globeLine,
  clipboardCheckLine
);
