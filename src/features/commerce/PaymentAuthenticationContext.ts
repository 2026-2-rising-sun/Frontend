import { createContext } from 'react'
import type { PaymentAuthentications } from '../../domain/orderSheets'
export const PaymentAuthenticationContext = createContext<PaymentAuthentications | null>(null)
