import React from 'react';
import { Outlet } from 'react-router-dom';
import { HikeAlertPopups } from './HikeAlertPopups';
import { useHikeAlerts } from '../hooks/useHikeAlerts';
import { useMissingInTitle } from '../hooks/useMissingInTitle';

// Wraps the staff pages: the alerts are polled once and the pop-ups stay while the staff move between pages
export const StaffAlertsLayout: React.FC = () => {
  const { popups, hidden, missing, dismiss, dismissAll } = useHikeAlerts();
  useMissingInTitle(missing);

  return (
    <>
      <Outlet />
      <HikeAlertPopups alerts={popups} hiddenCount={hidden.length} onDismiss={dismiss} onDismissAll={dismissAll} />
    </>
  );
};