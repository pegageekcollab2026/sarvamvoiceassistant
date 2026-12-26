// Modified from the Pega DX Component Builder template; see NOTICE.md.
import type { C11nEnv } from '@pega/pcore-pconnect-typedefs/interpreter/c11n-env';

export interface PConnProps {
  getPConnect: () => C11nEnv;
}

export interface PConnFieldProps extends PConnProps {
  label: string;
  required: boolean;
  disabled: boolean;
  value: any;
  validatemessage: string;
  status?: string;
  onChange?: any;
  onBlur?: any;
  readOnly: boolean;
  testId: string;
  helperText: string;
  displayMode?: string;
  hideLabel: boolean;
  placeholder?: string;
  fieldMetadata?: any;
  additionalProps?: any;
}
