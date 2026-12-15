// Fixture for symmetryclassic.yml: "ruleid:" lines must match, "ok:" lines must not. opengrep scan --test rules/
#include "stdafx.h"

void CMultiMaxThread::UpdateStoredProcedure()
{
    TRY
    {
        // ruleid: legacy-executesql-result-ignored-in-dbexception-catch
        GetDatabase()->ExecuteSQL(strSQL);
        preferences[UpdatedItem] = 1;
    }
    CATCH(CDBException, e)
    {
        App.AddSystemMsgToOperatingSystemLog(e->m_strError);
    }
    END_CATCH
}

void CChargeSet::Clear()
{
    try
    {
        // ruleid: legacy-executesql-result-ignored-in-dbexception-catch
        m_pDatabase->ExecuteSQL("DELETE FROM ChargeableOptionTable;");
    }
    catch (CDBException *e)
    {
        e->Delete();
    }
}

void CMultiMaxThread::CheckedUpdate()
{
    TRY
    {
        // ok: legacy-executesql-result-ignored-in-dbexception-catch
        if (!GetDatabase()->ExecuteSQL(strSQL)) return;
        // ok: legacy-executesql-result-ignored-in-dbexception-catch
        BOOL ok = GetDatabase()->ExecuteSQL(strSQL);
        // ok: legacy-executesql-result-ignored-in-dbexception-catch
        pDatabase->CDatabase::ExecuteSQL(strSQL);
        // ok: legacy-executesql-result-ignored-in-dbexception-catch
        ((CDatabase*)m_pDatabase)->ExecuteSQL(strSQL);
    }
    CATCH(CDBException, e)
    {
    }
    END_CATCH
}

void CMultiMaxThread::Unguarded()
{
    TRY
    {
        Foo();
    }
    CATCH(CMemoryException, e)
    {
    }
    END_CATCH
    // ok: legacy-executesql-result-ignored-in-dbexception-catch
    GetDatabase()->ExecuteSQL(strSQL);
}
