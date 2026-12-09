import { useState, useEffect, useCallback, useRef } from "react";
import { 
  collection, 
  doc, 
  getDoc,
  getDocs, 
  addDoc, 
  updateDoc,
  query,
  where,
  orderBy
} from "firebase/firestore";
import { db } from "@/firebase/config";
import { useToast } from "@/hooks/use-toast";

export interface Client {
  id: string;
  name: string;
  address: string | null;
  gstin: string | null;
  state: string | null;
  code: string | null;
  place_of_supply: string | null;
  created_at: string;
  updated_at: string;
}

// ---- Shared cache of "clients that have at least one invoice" ----
// Loading this needs the full clients + invoices collections, so both queries run in
// parallel and the result is shared across pages and searches (see refreshClients).

const loadClientsWithInvoices = async (): Promise<Client[]> => {
  const [clientsSnap, invoicesSnap] = await Promise.all([
    getDocs(query(collection(db, "clients"), orderBy("name"))),
    getDocs(collection(db, "invoices")),
  ]);

  const clientIdsWithInvoices = new Set(invoicesSnap.docs.map(d => d.data().client_id));

  // Keep clients with invoices, deduplicated by name (case-insensitive)
  const seenNames = new Set<string>();
  const result: Client[] = [];
  clientsSnap.docs.forEach(d => {
    if (!clientIdsWithInvoices.has(d.id)) return;
    const client = { id: d.id, ...d.data() } as Client;
    const nameKey = (client.name || "").trim().toUpperCase();
    if (seenNames.has(nameKey)) return;
    seenNames.add(nameKey);
    result.push(client);
  });
  return result;
};

// Last loaded list (shown instantly) + the in-flight refresh (so parallel callers share one request)
let cachedClients: Client[] | null = null;
let inflight: Promise<Client[]> | null = null;

// Read-only: re-load the list from Firestore and update the cache
const refreshClients = () => {
  if (!inflight) {
    inflight = loadClientsWithInvoices()
      .then(result => {
        cachedClients = result;
        return result;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
};

// Call after invoices are created/updated/deleted so the next load is fresh
export const invalidateClientsCache = () => {
  cachedClients = null;
};

export const useClients = () => {
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const { toast } = useToast();
  // Current search term, so a background refresh keeps the search filter applied
  const searchTermRef = useRef("");

  const applySearch = useCallback((list: Client[]) => {
    const term = searchTermRef.current;
    return term ? list.filter(c => (c.name || "").toLowerCase().includes(term)) : list;
  }, []);

  // Show the saved list instantly (if any), then refresh from Firestore in the background
  const fetchClients = useCallback(async () => {
    const hadCache = cachedClients !== null;
    if (cachedClients) {
      setClients(applySearch(cachedClients));
      setLoading(false);
    }
    try {
      const fresh = await refreshClients();
      setClients(applySearch(fresh));
    } catch (error: any) {
      if (hadCache) return; // keep showing the saved list if the background refresh fails
      toast({
        title: "Error",
        description: error.message || "Failed to fetch clients",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [toast, applySearch]);

  const searchClients = async (searchTerm: string) => {
    try {
      setLoading(true);
      // Filter the list in memory — no extra Firestore reads per search
      searchTermRef.current = searchTerm.trim().toLowerCase();
      const allClients = cachedClients ?? await refreshClients();
      setClients(applySearch(allClients));
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to search clients",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const createClient = async (client: Omit<Client, "id" | "created_at" | "updated_at">) => {
    try {
      const now = new Date().toISOString();
      const clientData = {
        ...client,
        created_at: now,
        updated_at: now
      };
      
      const docRef = await addDoc(collection(db, "clients"), clientData);
      
      const newClient: Client = {
        id: docRef.id,
        ...clientData
      };
      
      setClients(prev => [...prev, newClient].sort((a, b) => a.name.localeCompare(b.name)));
      
      toast({
        title: "Success",
        description: "Client created successfully",
      });
      
      return newClient;
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to create client",
        variant: "destructive",
      });
      return null;
    }
  };

  const getOrCreateClient = async (clientData: Omit<Client, "id" | "created_at" | "updated_at">) => {
    try {
      // Try to find existing client by name (case-insensitive)
      const clientsRef = collection(db, "clients");
      const querySnapshot = await getDocs(clientsRef);
      
      const searchName = (clientData.name || "").trim().toUpperCase();
      const existingDoc = querySnapshot.docs.find(d => {
        const name = (d.data().name || "").trim().toUpperCase();
        return name === searchName;
      });
      
      if (existingDoc) {
        // Update the existing client with the latest data
        const updates: Record<string, any> = {};
        updates.name = clientData.name;
        if (clientData.address !== undefined) updates.address = clientData.address;
        if (clientData.gstin !== undefined) updates.gstin = clientData.gstin;
        if (clientData.state !== undefined) updates.state = clientData.state;
        if (clientData.code !== undefined) updates.code = clientData.code;
        if (clientData.place_of_supply !== undefined) updates.place_of_supply = clientData.place_of_supply;
        updates.updated_at = new Date().toISOString();
        
        const clientRef = doc(db, "clients", existingDoc.id);
        await updateDoc(clientRef, updates);
        
        return {
          id: existingDoc.id,
          ...existingDoc.data(),
          ...updates
        } as Client;
      }
      
      // Create new client if not found
      return await createClient(clientData);
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to get or create client",
        variant: "destructive",
      });
      return null;
    }
  };

  const getClientById = async (clientId: string) => {
    try {
      const clientDoc = await getDoc(doc(db, "clients", clientId));
      if (clientDoc.exists()) {
        return {
          id: clientDoc.id,
          ...clientDoc.data()
        } as Client;
      }
      return null;
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to fetch client",
        variant: "destructive",
      });
      return null;
    }
  };

  const updateClient = async (clientId: string, updates: Partial<Omit<Client, "id" | "created_at" | "updated_at">>) => {
    try {
      const clientRef = doc(db, "clients", clientId);
      await updateDoc(clientRef, {
        ...updates,
        updated_at: new Date().toISOString()
      });
      
      // Update local state
      setClients(prev => prev.map(client => 
        client.id === clientId 
          ? { ...client, ...updates, updated_at: new Date().toISOString() }
          : client
      ));
      
      toast({
        title: "Success",
        description: "Client updated successfully",
      });
      
      return true;
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to update client",
        variant: "destructive",
      });
      return false;
    }
  };

  useEffect(() => {
    fetchClients();
  }, [fetchClients]);

  return {
    clients,
    loading,
    fetchClients,
    searchClients,
    createClient,
    getOrCreateClient,
    getClientById,
    updateClient,
  };
};