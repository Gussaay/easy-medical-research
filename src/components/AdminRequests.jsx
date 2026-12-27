import ServiceInbox from './ServiceInbox.jsx';
// The same inbox layout is used by the requester and by authorized team
// managers. Its query is account-scoped by Firestore and independently secured.
export function RequestsTab({L}){return <ServiceInbox team L={L}/>;}
