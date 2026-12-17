import { createContext } from 'react'
import type { PaymentAuthentications } from '../../domain/orders'
export const PaymentAuthenticationContext = createContext<PaymentAuthentications | null>(null)
