import {  createContext, useContext, type ReactNode } from "react"

interface ServerContextType {
    compilerUrl : string
    contestApiUrl : string
    submissionApiUrl : string
    checkApiUrl : string
    auth : string
    authApiUrl : string
    mockAuth : string
}

const serverContext : ServerContextType = {
    auth : 'auth',
    authApiUrl : 'https://auth.riscvcourse.ru/api',
    compilerUrl : 'https://riscv.riscvcourse.ru/riscvcourse.compiler.v1.Compiler/Compile',
    contestApiUrl : 'https://contests.riscvcourse.ru/api',
    submissionApiUrl : 'https://submission.riscvcourse.ru/api',
    checkApiUrl : 'https://check.riscvcourse.ru/api',
    mockAuth : 'mockauth',
}

const ServerConnectionContext = createContext(serverContext)

interface ProviderProps {
    children : ReactNode
}

export const ServerConnectionProvider = ({ children } : ProviderProps) => (
    <ServerConnectionContext.Provider value={serverContext}>
        { children }
    </ServerConnectionContext.Provider>
)


// Custom hook
export function useServerConnection() : ServerContextType  {
    const context = useContext(ServerConnectionContext)

    if (!context) {
        throw new Error('Server Connection context must be inside Server Connection Provider')
    }

    return context
}
