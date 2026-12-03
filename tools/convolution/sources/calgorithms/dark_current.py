'''
This notebook contains the functions for analyzing and plotting the dark current
data that may be acquired during TVAC ramping.

Thie module includes the following:
    fitSimpleDark
    fitDarkCurrentRamp
    plotDarkCurrentRamp
    
Created On: April 24th, 2019
Created By: Paul Corlies

Last Edited On: April 26th, 2019
Last Edited By: Paul Corlies

Updates:
    
'''

import os
import numpy as np
from calgorithms.general import *

datapath  = os.getenv('CALDATAPATH')

def fitSimpleDark(data,size='full'):
    '''
    This function will find the dark current as a function of temperature and 
    integration time from the 441TEMP tests.  This is for the simple dark current
    fitting of a many exposure time script (i.e. Part #3).  For more complex 
    fitting of dark current with temperature see fitDarkCurrentRamp.
    
    Inputs:
        
        data - data parser product.  Data for the photon transfer is collected
        under prefix 441TEMP.  Provide part numbers accordingly.  Image data
        must be loaded.

        size - size of square region in the center of the array over which to get 
        the average response of the CCD. Defaults to the full frame.
        
    Outputs:
        
        exps - array of exposure times at which data was acquired
        
        DC - corresponding DC frame average for each exposure time
        
        fits - the corresponding slope, intercept, and r**2 of the best fit line
    '''

    import numpy as np
    from scipy.stats.stats import linregress
    from calgorithms.general import linear_wls_fit
    
    #Find unique exposure times
    unique_exps = np.unique(data['exposure'])
    
    #Loop through for each and find frame average
    exps = []
    DC = []
    DC_err = []
    for exp in unique_exps:
        #Find frames of matching exposure
        ind = np.where(data['exposure']==exp)
        #Check is subarray used
        if size=='full':
            DC.append(np.average(data['image'][ind]))
            DC_err.append(np.std(data['image'][ind]))
        else:
            DC.append(np.average(data['image'][ind,600-size:600+size,824-size:824+size]))
            DC_err.append(np.std(data['image'][ind,600-size:600+size,824-size:824+size]))
        exps.append(exp)
    
    #Convert to arrays        
    exps = np.asarray(exps)
    DC = np.asarray(DC)
    DC_err = np.asarray(DC_err)
    
    #Linear fit using linregress
    #slope, intercept, r_value, _,_ = linregress(exps, DC)
    #return exps, DC, (slope,intercept,r_value**2)
    
    #Fit linear regression with errors
    m,m_err,b,b_err = linear_wls_fit(exps,DC,DC_err)
    return exp, DC, DC_err, m, m_err, b, b_err


def fitDarkCurrentRamp(data,size='full',fit_std=True):
    '''
    This function will find the dark current as a function of temperature and 
    integration time from the 441TEMP tests.  We find vs integration time as well
    because at short times the DC is not resolved - therefore simply normalizing
    by integration time would skew results at low values of dark current.
    
    This function will then loop through and for each unique temperature and 
    integration time combination and will fit an exponential to the dark current.
    
    Inputs:
        
        data - data parser product.  Data for the photon transfer is collected
        under prefix 441TEMP.  Provide part numbers accordingly.  Image data
        must be loaded.

        size - size of square region in the center of the array over which to get 
        the average response of the CCD. Defaults to the full frame.
        
        fit_std - flag whether to fit the exponential to the average of the dark
        current frames or the standard deviation of the frames.
        
    Outputs:
        
        DC_result - dictionary containing the dark current results
            Keys include:
                temp: [1 x n] array of temperatures
                exposure: [1 x m] array of unique exposure times
                avg: [n x m] array of averaged dark current data
                std: [n x m] array of standard deviation of dark current data
                fits: [3 x m] array of exponetial parameter fits to each integration time
    '''

    #Setup a boolean array, selecting region of provided size
    if size=='full':
        central = np.ones((1200,1648))
    else:
        central = np.zeros((1200,1648))
        central[600-size:600+size,824-size:824+size] = 1
        
    ind = np.where(central==1)
    
    #First let's find the unique temperature and integration times
    unique_temps = np.unique(data['temp'])
    unique_exps = np.unique(data['exposure'])
    
    #NaN array to store results
    DC_avg = np.ones((len(unique_temps),len(unique_exps)))*np.nan
    DC_std = np.ones((len(unique_temps),len(unique_exps)))*np.nan
    
    #Loop through and for each temperature and exposure and get the RN
    for i,temp in enumerate(unique_temps):      
        for j,exp in enumerate(unique_exps):
    
            #Find the non-bias frames
            DC_ind = np.where((data['temp']==temp)&(data['exposure']==exp))[0]
            
            #Average the frames to create a master frame
            DC = np.average(data['image'][DC_ind],axis=0)
    
            #And the bias                    
            bias_ind = np.where((data['temp']==temp)&(data['exposure']==0))[0]
    
            #Average the bias frames to a master bias
            bias = np.average(data['image'][bias_ind],axis=0)
            
            #Now subtract the bias and calculate statistics
            DC_avg[i,j] = np.average(DC[ind]-bias[ind])
            DC_std[i,j] = np.std(DC[ind]-bias[ind])
            
    #Now let's fit the data with exponentials
    from scipy.optimize import curve_fit
    
    #Simply function to fit the exponential shape of the dark current
    def exp_func(temp,A,B,C):
        return A*np.exp(B*temp)+C
        
    DC_fits = []
    for i in range(DC_avg.shape[1]):
        
        #Although all data should exist, we will still remove possible NaNs
        ind = np.where(~np.isnan(DC_avg[:,i]))
        
        #Run the curve fit on the data
        if fit_std:
            popt,_ = curve_fit(unique_temps[ind],DC_std[ind,i])
        else:
            popt,_ = curve_fit(unique_temps[ind],DC_avg[ind,i])
            
        #Store the results
        DC_fits.append(popt)
        
    #Turn to array for easy of use
    DC_fits = np.asarray(fits)
            
            
    DC_result = {}
    DC_result['temp'] = unique_temps
    DC_result['exposure'] = unique_exps
    DC_result['avg'] = DC_avg
    DC_result['std'] = DC_std
    DC_result['fits'] = DC_fits
    
    return DC_result
    
def plotDarkCurrentRamp(DC_result,plot_std=True):
    '''
    Inputs:
        
        DC_result - the output of the fitDarkCurrent routine that includes the
        unique temperatures, integration times, and exponential fits to the data
        
        plot_std - boolean flag to plot either the standard deviation or average
        data from the DC_result.  Standard deviations are a better metric for 
        the noise in the frame.
        
    Outputs:
        
        Creates a figure that will display the dark current exponential curve,
        with the best fit exponential curve to each unique integration time 
        of the dark current that was acquired.
    '''
    
    def exp_func(temp,A,B,C):
        return A*np.exp(B*temp)+C
        
        
    from matplotlib import pyplot as plt
    
    #Setup the figure for plotting
    fig,ax = plt.subplots(figsize=(12,8))
    
    #Setup some color values
    ncolors = len(DC_result['fits'])
    colors = plt.cm.spectral(np.linspace(0.05,0.95,ncolors))

    for i,fit in enumerate(DC_result['fits']):
        
        #First plot the raw data
        if plot_std:
            plt.plot(DC_result['temp'],DC_result['std'][:,i],'.',color=colors[i],
                        label = 'Exposure Time: %03dms'%DC_result['exposure'][i])
        else:
            plt.plot(DC_result['temp'],DC_result['avg'][:,i],'.',color=colors[i],
                     label = 'Exposure Time: %03dms'%DC_result['exposure'][i])
            
        #Now plot the best fit
        popt = DC_result['fits'][i]
        fit = exp_func(DC_result['temp'],popt[0],popt[1],popt[2])
        plt.plot(DC_result['temp'],fit,color=colors[i],
                    label = 'DN = %0.1fe$^{%0.2f}$+%0.1f'%(popt[0],popt[1],popt[2]))
            
        
    #Some final figure formatting
    ax.set_xlabel('Temperature [C]',fontsize=28)
    ax.set_ylabel('Dark Current [DN]',fontsize=28)
    ax.tick_params(labelsize=22)
    plt.legend(loc=2,frameon=False,prop={'size':18})
    plt.show()
    
    
    